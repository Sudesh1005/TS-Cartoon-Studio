import { unzipSync, zipSync } from "fflate";
import {
  createEmptyProject,
  parseProject,
  type Project,
  type ProjectSettings,
} from "@cartoon/schema";
import { useAssets } from "../store/assets";
import { useEditor } from "../store/editor";
import { useProject } from "../store/project";
import { useWorkspace } from "../store/workspace";
import { idbGet, idbSet } from "./fs/idb";
import {
  PROJECT_FILE,
  copyProject,
  createProjectDir,
  fileExists,
  fsSupported,
  getPermission,
  listFiles,
  listProjects,
  openProjectDir,
  readFile,
  removeFile,
  safeSegments,
  sanitizeName,
  writeFile,
} from "./fs/workspace";
import { evictGltf, importModel, parseModelBuffer, type ModelInfo } from "./models";
import { loadTexture, validateTextureFile } from "./textures";
import { clearBuffers, decodeFile, dropBuffer, getAudioContext, setBuffer } from "./audio/buffers";
import { bufferToWav } from "./audio/wav";

type Dir = FileSystemDirectoryHandle;

const WS_KEY = "workspace-handle";
const AUTOSAVE_MS = 2500;
const MAX_ZIP_BYTES = 1024 * 1024 * 1024; // 1 GB (ZIP is built in memory)

const ws = () => useWorkspace.getState();
const patch = (p: Parameters<ReturnType<typeof ws>["patch"]>[0]) => ws().patch(p);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

/** Run a long action with a visible "busy" label and error reporting. */
async function task<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
  patch({ busy: label, error: null });
  try {
    return await fn();
  } catch (e) {
    if (!isAbort(e)) patch({ error: msg(e) });
    return undefined;
  } finally {
    patch({ busy: null });
  }
}

/* ======================= workspace folder ======================= */

export async function initWorkspace(): Promise<void> {
  if (!fsSupported()) return patch({ status: "none" });
  try {
    const h = await idbGet<Dir>(WS_KEY);
    if (!h) return patch({ status: "none" });
    const perm = await getPermission(h, false);
    patch({ root: h, status: perm === "granted" ? "ready" : "needs-permission" });
    if (perm === "granted") await refreshProjects();
  } catch {
    patch({ status: "none" });
  }
}

async function setWorkspace(h: Dir): Promise<void> {
  await idbSet(WS_KEY, h);
  patch({ root: h, status: "ready", error: null });
  await refreshProjects();
}

export async function chooseWorkspace(): Promise<void> {
  await task("Choosing folder…", async () => {
    const h = await window.showDirectoryPicker!({ mode: "readwrite", id: "cartoon-studio" });
    await setWorkspace(h);
  });
}

/** Must be called from a click (browser requirement for the permission prompt). */
export async function reconnectWorkspace(): Promise<void> {
  const root = ws().root;
  if (!root) return;
  await task("Reconnecting…", async () => {
    const perm = await getPermission(root, true);
    if (perm !== "granted") throw new Error("Permission to the folder was not granted.");
    patch({ status: "ready" });
    await refreshProjects();
  });
}

export async function refreshProjects(): Promise<void> {
  const root = ws().root;
  if (!root) return;
  try {
    patch({ projects: await listProjects(root) });
  } catch (e) {
    patch({ error: `Could not read the workspace folder: ${msg(e)}` });
  }
}

/** Development/testing only: use any directory handle as the workspace. */
export const devSetWorkspace = setWorkspace;

/* ======================= project files ======================= */

async function writeProjectJson(dir: Dir, p: Project): Promise<void> {
  // Keep the previous version as project.json.bak in case something goes wrong.
  try {
    await writeFile(dir, `${PROJECT_FILE}.bak`, await readFile(dir, PROJECT_FILE));
  } catch {
    /* first save: nothing to back up */
  }
  await writeFile(dir, PROJECT_FILE, JSON.stringify(p, null, 2));
}

let ignoreChanges = false;
let lastSavedRef: Project | null = null;

/** Make `p` the open project. */
function activate(p: Project, dir: Dir, folder: string, models: ModelInfo[], textures: { id: string; name: string }[] = []): void {
  ignoreChanges = true;
  try {
    useEditor.getState().select(null);
    useAssets.getState().setModels(models);
    useAssets.getState().setTextures(textures);
    useAssets.getState().setError(null);
    useProject.getState().loadProject(p);
  } finally {
    ignoreChanges = false;
  }
  lastSavedRef = useProject.getState().project;
  patch({ currentDir: dir, currentFolder: folder, save: "saved", saveError: null, lastSaved: Date.now() });
}

export async function createNewProject(name: string, settings: ProjectSettings): Promise<void> {
  const root = ws().root;
  if (!root) return;
  await task("Creating project…", async () => {
    const p = createEmptyProject(name.trim() || "Untitled Project");
    p.settings = settings;
    const { dir, folder } = await createProjectDir(root, p.name);
    await writeProjectJson(dir, p);
    activate(p, dir, folder, []);
  });
}

async function loadModels(dir: Dir, p: Project): Promise<{ models: ModelInfo[]; missing: string[] }> {
  const models: ModelInfo[] = [];
  const missing: string[] = [];
  for (const a of p.assets) {
    if (a.kind !== "model") continue;
    try {
      const file = await readFile(dir, a.path);
      const info = await parseModelBuffer(await file.arrayBuffer(), a.path.split("/").pop()!, {
        id: a.id,
        bytes: file.size,
      });
      models.push(info);
    } catch (e) {
      missing.push(`${a.path} (${msg(e)})`);
    }
  }
  return { models, missing };
}

async function loadTextures(dir: Dir, p: Project, missing: string[]): Promise<{ id: string; name: string }[]> {
  const out: { id: string; name: string }[] = [];
  for (const a of p.assets) {
    if (a.kind !== "texture") continue;
    try {
      await loadTexture(a.id, await readFile(dir, a.path));
      out.push({ id: a.id, name: a.path.split("/").pop()! });
    } catch (e) {
      missing.push(`${a.path} (${msg(e)})`);
    }
  }
  return out;
}

async function loadAudio(dir: Dir, p: Project, missing: string[]): Promise<void> {
  clearBuffers();
  for (const a of p.assets) {
    if (a.kind !== "audio") continue;
    try {
      setBuffer(a.id, await decodeFile(await readFile(dir, a.path)));
    } catch (e) {
      missing.push(`${a.path} (${msg(e)})`);
    }
  }
}

export async function openProject(folder: string): Promise<void> {
  const root = ws().root;
  if (!root) return;
  patch({ notice: null });
  await task("Opening project…", async () => {
    const dir = await openProjectDir(root, folder);
    let json: unknown;
    try {
      json = JSON.parse(await (await readFile(dir, PROJECT_FILE)).text());
    } catch {
      throw new Error(`${folder}: project.json is missing or damaged. If project.json.bak exists in that folder, copy it over project.json.`);
    }
    const r = parseProject(json);
    if (!r.ok) throw new Error(`${folder}: project.json is invalid (${r.error}).`);
    const { models, missing } = await loadModels(dir, r.project);
    const textures = await loadTextures(dir, r.project, missing);
    await loadAudio(dir, r.project, missing);
    activate(r.project, dir, folder, models, textures);
    if (missing.length) patch({ notice: `Some asset files could not be loaded:\n${missing.join("\n")}` });
  });
}

/* ======================= saving ======================= */

let chain: Promise<void> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | undefined;

async function doSave(): Promise<void> {
  const dir = ws().currentDir;
  const project = useProject.getState().project;
  if (!dir || !project) return;
  if (lastSavedRef === project && ws().save !== "error") return;

  patch({ save: "saving", saveError: null });
  try {
    await writeProjectJson(dir, project);
    lastSavedRef = project;
    const changedMeanwhile = useProject.getState().project !== project;
    patch({ save: changedMeanwhile ? "dirty" : "saved", lastSaved: Date.now() });
    if (changedMeanwhile) schedule();
  } catch (e) {
    patch({ save: "error", saveError: msg(e) });
  }
}

export function saveNow(): Promise<void> {
  clearTimeout(timer);
  chain = chain.then(doSave);
  return chain;
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(() => void saveNow(), AUTOSAVE_MS);
}

/** Call once at startup: autosave on change + warn before closing with unsaved work. */
export function startAutosave(): void {
  useProject.subscribe((s, prev) => {
    if (ignoreChanges || !s.project || s.project === prev.project || !ws().currentDir) return;
    if (ws().save !== "saving") patch({ save: "dirty" });
    schedule();
  });
  window.addEventListener("beforeunload", (e) => {
    if (ws().save === "dirty" || ws().save === "saving") {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

export async function saveAs(newName: string): Promise<void> {
  const root = ws().root;
  const from = ws().currentDir;
  if (!root || !from) return;
  const name = newName.trim();
  if (!name) return patch({ error: "Enter a name for the copy." });
  await saveNow();
  await task("Saving a copy…", async () => {
    const { dir, folder } = await createProjectDir(root, name);
    await copyProject(from, dir, ["Exports"]);
    patch({ currentDir: dir, currentFolder: folder });
    useProject.getState().rename(name);
    await saveNow();
    await refreshProjects();
  });
}

export async function closeCurrentProject(): Promise<void> {
  await saveNow();
  if (ws().save === "error") return; // keep the project open so work isn't lost
  useProject.getState().closeProject();
  useAssets.getState().setModels([]);
  useAssets.getState().setTextures([]);
  clearBuffers();
  useEditor.getState().select(null);
  lastSavedRef = null;
  patch({ currentDir: null, currentFolder: null, save: "idle", notice: null });
  await refreshProjects();
}

/* ======================= assets ======================= */

async function uniquePath(dir: Dir, folder: string, base: string, ext: string): Promise<string> {
  for (let n = 1; ; n++) {
    const path = `${folder}/${base}${n > 1 ? `_${n}` : ""}.${ext}`;
    if (!(await fileExists(dir, path))) return path;
  }
}

/** Copy model files into the project folder, register them, and place nothing yet. */
export async function importModelsIntoProject(files: File[]): Promise<ModelInfo[]> {
  const dir = ws().currentDir;
  const assets = useAssets.getState();
  if (!dir) return [];
  const added: ModelInfo[] = [];
  const errors: string[] = [];
  assets.setError(null);

  for (const file of files) {
    assets.setImporting({ name: file.name, progress: 0 });
    let info: ModelInfo | undefined;
    try {
      ({ info } = await importModel(file, (progress) => assets.setImporting({ name: file.name, progress })));
      const ext = file.name.split(".").pop()!.toLowerCase();
      const path = await uniquePath(dir, "Characters", sanitizeName(info.name, "model"), ext);
      await writeFile(dir, path, file);
      useProject.getState().addAsset({ id: info.id, kind: "model", path });
      assets.addModel(info);
      added.push(info);
    } catch (e) {
      if (info) evictGltf(info.id);
      errors.push(msg(e));
    }
  }
  assets.setImporting(null);
  assets.setError(errors.length ? errors.join("\n") : null);
  return added;
}

/** Copy an image into Textures/ and register it. Returns the new asset id, or null on error. */
export async function importTextureIntoProject(file: File): Promise<string | null> {
  const dir = ws().currentDir;
  if (!dir) return null;
  const err = validateTextureFile(file);
  if (err) {
    useAssets.getState().setError(err);
    return null;
  }
  try {
    const id = crypto.randomUUID();
    await loadTexture(id, file); // decode first: never save a broken image
    const ext = file.name.split(".").pop()!.toLowerCase();
    const path = await uniquePath(dir, "Textures", sanitizeName(file.name.replace(/\.[^.]+$/, ""), "texture"), ext);
    await writeFile(dir, path, file);
    useProject.getState().addAsset({ id, kind: "texture", path });
    useAssets.getState().addTexture({ id, name: path.split("/").pop()! });
    useAssets.getState().setError(null);
    return id;
  } catch (e) {
    useAssets.getState().setError(msg(e));
    return null;
  }
}

const AUDIO_EXT = /\.(wav|mp3|ogg|oga|webm|m4a|aac|flac)$/i;

/** Write an audio file into Audio/ and register it as an asset. */
async function registerAudio(dir: Dir, blob: Blob, baseName: string, ext: string, buf: AudioBuffer): Promise<string> {
  const id = crypto.randomUUID();
  const path = await uniquePath(dir, "Audio", sanitizeName(baseName, "audio"), ext);
  await writeFile(dir, path, blob);
  setBuffer(id, buf);
  useProject.getState().addAsset({ id, kind: "audio", path, duration: buf.duration });
  return id;
}

/** Import audio files (decoded first, so a broken file is never saved). Returns the new asset ids. */
export async function importAudioFiles(files: File[]): Promise<string[]> {
  const dir = ws().currentDir;
  if (!dir) return [];
  const ids: string[] = [];
  const errors: string[] = [];
  for (const f of files) {
    try {
      if (!AUDIO_EXT.test(f.name) && !f.type.startsWith("audio/")) throw new Error("not an audio file");
      if (f.size > 300 * 1024 * 1024) throw new Error("larger than 300 MB");
      const buf = await decodeFile(f);
      const ext = (f.name.match(/\.([a-z0-9]+)$/i)?.[1] ?? "wav").toLowerCase();
      ids.push(await registerAudio(dir, f, f.name.replace(/\.[^.]+$/, ""), ext, buf));
    } catch (e) {
      errors.push(`${f.name}: ${msg(e)}`);
    }
  }
  patch({ error: errors.length ? errors.join("\n") : null });
  return ids;
}

/** Save a finished microphone recording as a WAV asset. */
export async function saveRecording(samples: Float32Array, sampleRate: number, name: string): Promise<string | null> {
  const dir = ws().currentDir;
  if (!dir || samples.length === 0) return null;
  try {
    const buf = getAudioContext().createBuffer(1, samples.length, sampleRate);
    buf.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    return await registerAudio(dir, bufferToWav(buf), name, "wav", buf);
  } catch (e) {
    patch({ error: msg(e) });
    return null;
  }
}

/** Save a rendered AudioBuffer (a merge/bounce) as a new asset. */
export async function saveBuffer(buf: AudioBuffer, name: string): Promise<string | null> {
  const dir = ws().currentDir;
  if (!dir) return null;
  try {
    return await registerAudio(dir, bufferToWav(buf), name, "wav", buf);
  } catch (e) {
    patch({ error: msg(e) });
    return null;
  }
}

/** Write a file into the project's Exports/ folder and tell the user where it went. */
export async function saveToExports(blob: Blob, baseName: string, ext: string): Promise<string | null> {
  const dir = ws().currentDir;
  if (!dir) return null;
  try {
    const path = await uniquePath(dir, "Exports", sanitizeName(baseName, "export"), ext);
    await writeFile(dir, path, blob);
    patch({ notice: `Saved ${path} in the project folder.` });
    return path;
  } catch (e) {
    patch({ error: msg(e) });
    return null;
  }
}

/** Delete an audio file from the project, unless a scene still uses it. */
export async function removeAudioAsset(id: string): Promise<void> {
  const dir = ws().currentDir;
  const project = useProject.getState().project;
  const asset = project?.assets.find((a) => a.id === id);
  if (!dir || !project || !asset) return;
  for (const sc of project.scenes) {
    if (sc.audioClips.some((c) => c.asset === id)) {
      patch({ error: `Cannot remove: it is used on the audio timeline of ${sc.name}. Delete those clips first.` });
      return;
    }
  }
  try {
    await removeFile(dir, asset.path);
  } catch {
    /* already gone */
  }
  useProject.getState().removeAsset(id);
  dropBuffer(id);
}

/** Delete a model from the project, unless a scene still uses it. */
export async function removeModelAsset(id: string): Promise<void> {
  const dir = ws().currentDir;
  const project = useProject.getState().project;
  const asset = project?.assets.find((a) => a.id === id);
  if (!dir || !project || !asset) return;

  for (const sc of project.scenes) {
    const user = sc.objects.find((o) => o.assetId === id);
    if (user) {
      useAssets.getState().setError(`Cannot remove: "${user.name}" in ${sc.name} uses this model. Delete it from the scene first.`);
      return;
    }
  }
  try {
    await removeFile(dir, asset.path);
  } catch {
    /* already gone */
  }
  useProject.getState().removeAsset(id);
  useAssets.getState().removeModel(id);
  evictGltf(id);
}

/* ======================= ZIP export / import ======================= */

const STORED = /\.(glb|png|jpe?g|mp3|mp4|webm|zip|ogg|aac)$/i;

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** ZIP the open project (without Exports/, which can hold large videos). */
export async function exportZip(): Promise<void> {
  const dir = ws().currentDir;
  const folder = ws().currentFolder;
  if (!dir || !folder) return;
  await saveNow();
  await task("Creating ZIP…", async () => {
    const files: Record<string, [Uint8Array, { level: 0 | 1 }]> = {};
    let total = 0;
    for (const path of await listFiles(dir, "", ["Exports"])) {
      const f = await readFile(dir, path);
      total += f.size;
      if (total > MAX_ZIP_BYTES) throw new Error("Project is larger than 1 GB: too big to ZIP in the browser. Copy the project folder instead.");
      files[`${folder}/${path}`] = [new Uint8Array(await f.arrayBuffer()), { level: STORED.test(path) ? 0 : 1 }];
    }
    download(new Blob([zipSync(files) as BlobPart], { type: "application/zip" }), `${folder}.zip`);
  });
}

/** Restore a project from a ZIP made by exportZip (or a zipped project folder). */
export async function importZip(file: File): Promise<void> {
  const root = ws().root;
  if (!root) return;
  if (file.size > MAX_ZIP_BYTES) return patch({ error: "ZIP is larger than 1 GB." });
  let openedFolder: string | undefined;

  await task("Restoring from ZIP…", async () => {
    let unpacked = 0;
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (f) => {
        unpacked += f.originalSize;
        if (unpacked > MAX_ZIP_BYTES * 2) throw new Error("ZIP expands to more than 2 GB. Refusing to unpack it.");
        return !f.name.endsWith("/") && !f.name.startsWith("__MACOSX/") && !f.name.endsWith(".DS_Store");
      },
    });

    // project.json may be at the top or inside one folder.
    const manifest = Object.keys(entries).find((n) => n === PROJECT_FILE || /^[^/]+\/project\.json$/.test(n));
    if (!manifest) throw new Error("This ZIP does not contain a project.json, so it is not a Cartoon Studio project.");
    const prefix = manifest.slice(0, manifest.length - PROJECT_FILE.length);

    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder().decode(entries[manifest]));
    } catch {
      throw new Error("project.json inside the ZIP is not valid JSON.");
    }
    const r = parseProject(json);
    if (!r.ok) throw new Error(`project.json inside the ZIP is invalid (${r.error}).`);

    // Validate every path BEFORE writing anything (rejects "../" and absolute paths: zip-slip),
    // so a bad ZIP never leaves a half-written project folder behind.
    const items = Object.entries(entries)
      .filter(([name]) => name.startsWith(prefix))
      .map(([name, data]) => {
        const rel = name.slice(prefix.length);
        try {
          safeSegments(rel);
        } catch {
          throw new Error(`The ZIP contains an unsafe file path (${name}). Refusing to restore it.`);
        }
        return { rel, data };
      });

    const { dir, folder } = await createProjectDir(root, r.project.name);
    for (const { rel, data } of items) await writeFile(dir, rel, data as BlobPart);
    openedFolder = folder;
  });

  if (openedFolder) {
    await refreshProjects();
    await openProject(openedFolder);
  }
}
