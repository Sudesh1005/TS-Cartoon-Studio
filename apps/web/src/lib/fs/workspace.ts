import { parseProject } from "@cartoon/schema";

type Dir = FileSystemDirectoryHandle;

export const PROJECT_SUBDIRS = [
  "Characters",
  "Scenes",
  "Animations",
  "Audio",
  "Backgrounds",
  "Textures",
  "Exports",
] as const;

export const PROJECT_FILE = "project.json";

export function fsSupported(): boolean {
  return typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
}

/* ---------- names & paths ---------- */

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Make a string safe to use as a Windows/Mac/Linux file or folder name. */
export function sanitizeName(raw: string, fallback = "Untitled"): string {
  let s = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|[. ]+$/g, "")
    .slice(0, 60)
    .trim();
  if (!s) s = fallback;
  if (RESERVED.test(s)) s = `_${s}`;
  return s;
}

/** Split and validate a relative path. Throws on anything that could escape the folder. */
export function safeSegments(path: string): string[] {
  const parts = path.split("/");
  if (path.startsWith("/") || path.includes("\\") || parts.some((p) => p === "" || p === "." || p === ".." || p.includes(":"))) {
    throw new Error(`Unsafe path: ${path}`);
  }
  return parts;
}

/* ---------- permissions ---------- */

export async function getPermission(h: FileSystemHandle, request: boolean): Promise<PermissionState> {
  const opts = { mode: "readwrite" } as const;
  if (!h.queryPermission) return "granted"; // e.g. origin-private storage
  let p = await h.queryPermission(opts);
  if (p !== "granted" && request && h.requestPermission) p = await h.requestPermission(opts);
  return p;
}

/* ---------- basic file operations (paths are relative, '/'-separated) ---------- */

async function walk(root: Dir, parts: string[], create: boolean): Promise<Dir> {
  let dir = root;
  for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
  return dir;
}

export async function writeFile(root: Dir, path: string, data: Blob | BufferSource | string): Promise<void> {
  const parts = safeSegments(path);
  const name = parts.pop()!;
  const dir = await walk(root, parts, true);
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable(); // writes to a temp file, replaced on close()
  try {
    await w.write(data as FileSystemWriteChunkType);
    await w.close();
  } catch (e) {
    await w.abort().catch(() => {});
    throw e;
  }
}

export async function readFile(root: Dir, path: string): Promise<File> {
  const parts = safeSegments(path);
  const name = parts.pop()!;
  const dir = await walk(root, parts, false);
  return (await dir.getFileHandle(name)).getFile();
}

export async function fileExists(root: Dir, path: string): Promise<boolean> {
  try {
    await readFile(root, path);
    return true;
  } catch {
    return false;
  }
}

export async function removeFile(root: Dir, path: string): Promise<void> {
  const parts = safeSegments(path);
  const name = parts.pop()!;
  const dir = await walk(root, parts, false);
  await dir.removeEntry(name);
}

/** Every file below `dir`, as relative paths. */
export async function listFiles(dir: Dir, prefix = "", skipTop: string[] = []): Promise<string[]> {
  const out: string[] = [];
  for await (const [name, h] of dir.entries()) {
    if (!prefix && skipTop.includes(name)) continue;
    if (h.kind === "file") out.push(prefix + name);
    else out.push(...(await listFiles(h as Dir, `${prefix}${name}/`, skipTop)));
  }
  return out;
}

/* ---------- projects ---------- */

export interface ProjectSummary {
  folder: string;
  name: string;
  updatedAt: string;
  /** Set when project.json is missing or invalid. */
  problem?: string;
}

async function projectsDir(workspace: Dir): Promise<Dir> {
  return workspace.getDirectoryHandle("Projects", { create: true });
}

export async function listProjects(workspace: Dir): Promise<ProjectSummary[]> {
  const dir = await projectsDir(workspace);
  const out: ProjectSummary[] = [];
  for await (const [folder, h] of dir.entries()) {
    if (h.kind !== "directory") continue;
    let text: string;
    try {
      text = await (await readFile(h as Dir, PROJECT_FILE)).text();
    } catch {
      continue; // no project.json: not a project folder, ignore it
    }
    // The file exists, so always list it. A damaged project must stay visible,
    // otherwise the user thinks their work vanished.
    try {
      const r = parseProject(JSON.parse(text));
      out.push(
        r.ok
          ? { folder, name: r.project.name, updatedAt: r.project.updatedAt }
          : { folder, name: folder, updatedAt: "", problem: r.error },
      );
    } catch {
      out.push({ folder, name: folder, updatedAt: "", problem: "project.json is not valid JSON" });
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function openProjectDir(workspace: Dir, folder: string): Promise<Dir> {
  return (await projectsDir(workspace)).getDirectoryHandle(folder);
}

/** Create Projects/<name>/ (made unique) with the standard sub-folders. */
export async function createProjectDir(
  workspace: Dir,
  desiredName: string,
): Promise<{ dir: Dir; folder: string }> {
  const projects = await projectsDir(workspace);
  const base = sanitizeName(desiredName, "Project");
  let folder = base;
  for (let n = 2; ; n++) {
    try {
      await projects.getDirectoryHandle(folder);
      folder = `${base}_${n}`;
    } catch {
      break;
    }
  }
  const dir = await projects.getDirectoryHandle(folder, { create: true });
  for (const sub of PROJECT_SUBDIRS) await dir.getDirectoryHandle(sub, { create: true });
  return { dir, folder };
}

/** Copy every file of `from` into `to` (optionally skipping top-level folders). */
export async function copyProject(from: Dir, to: Dir, skipTop: string[] = []): Promise<void> {
  for (const path of await listFiles(from, "", skipTop)) {
    await writeFile(to, path, await readFile(from, path));
  }
}
