import { ProjectSettingsSchema } from "@cartoon/schema";
import { useAssets } from "../../store/assets";
import { useExportJob } from "../../store/exportJob";
import { useLibrary } from "../../store/library";
import { useProject } from "../../store/project";
import { useWorkspace } from "../../store/workspace";
import { placeFromLibrary, refreshLibrary, saveToLibrary } from "../characterLibrary";
import { createNewProject, importAudioFiles, importModelsIntoProject, importTextureIntoProject, openProject, refreshProjects, saveNow } from "../projectIO";
import { placeSceneFromLibrary, refreshSceneLibrary, saveSceneToLibrary } from "../sceneLibrary";
import { cancelExport, startExport } from "../render/runExport";
import { makePlan } from "../render/plan";
import { findObject } from "./execute";

/**
 * The things Claude can do that are not editor commands: bring files in, open/create/save projects, use the library,
 * start and watch an export. Each one calls the same function a button in the UI calls.
 */

const ws = () => useWorkspace.getState();
const MODEL_EXT = /\.(glb|gltf|vrm)$/i;
const AUDIO_EXT = /\.(wav|mp3|ogg|oga|webm|m4a|aac|flac)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;

function needProject() {
  const p = useProject.getState().project;
  if (!p) throw new Error("No project is open. Open or create a project first (project_action).");
  if (!ws().currentDir) throw new Error("The project folder is not available. Open the project again.");
  return p;
}

function bytesFromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** One file sent by the bridge: a model, an audio file or an image. */
export async function importFromBridge(payload: unknown): Promise<unknown> {
  const { name, base64 } = (payload ?? {}) as { name?: string; base64?: string };
  if (!name || !base64) throw new Error("Bad import request.");
  needProject();
  const file = new File([bytesFromBase64(base64) as BlobPart], name);
  ws().patch({ error: null });
  useAssets.getState().setError(null);

  if (MODEL_EXT.test(name)) {
    const [info] = await importModelsIntoProject([file]);
    const err = useAssets.getState().error;
    if (!info) throw new Error(err ?? `Could not import ${name}.`);
    return {
      kind: "model",
      name: info.name,
      meshes: info.meshes,
      bones: info.boneNames,
      morphs: info.morphTargets,
      clips: info.animations,
      materials: info.materials.map((m) => m.key),
      meshNames: info.meshNames,
      heightMetres: Math.round(info.height * 100) / 100,
    };
  }
  if (AUDIO_EXT.test(name)) {
    const [id] = await importAudioFiles([file]);
    if (!id) throw new Error(ws().error ?? `Could not import ${name}.`);
    const a = useProject.getState().project!.assets.find((x) => x.id === id);
    return { kind: "audio", name, seconds: a?.duration ? Math.round(a.duration * 100) / 100 : undefined };
  }
  if (IMAGE_EXT.test(name)) {
    const id = await importTextureIntoProject(file);
    if (!id) throw new Error(useAssets.getState().error ?? `Could not import ${name}.`);
    return { kind: "image", name };
  }
  throw new Error(`${name}: not a model (.glb .gltf .vrm), audio (.wav .mp3 .ogg .m4a .flac .webm) or image (.png .jpg .webp).`);
}

/* ----------------------------- projects ----------------------------- */

export async function projectAction(payload: unknown): Promise<unknown> {
  const p = (payload ?? {}) as { action?: string; name?: string; aspect?: string; resolution?: string; fps?: number };
  if (ws().status !== "ready") throw new Error("The workspace folder is not ready. Ask the user to choose it in the app (Choose folder) and allow access.");
  if (p.action === "list") {
    await refreshProjects();
    return { open: useProject.getState().project?.name ?? null, projects: ws().projects.map((x) => ({ name: x.name, ...(x.problem ? { problem: x.problem } : {}) })) };
  }
  if (p.action === "save") {
    needProject();
    await saveNow();
    return { saved: true, state: ws().save };
  }
  if (p.action === "open") {
    if (!p.name) throw new Error("open needs a project name.");
    await refreshProjects();
    const l = p.name.toLowerCase();
    const hit = ws().projects.find((x) => x.folder === p.name) ?? ws().projects.find((x) => x.name.toLowerCase() === l);
    if (!hit) throw new Error(`No project "${p.name}". Projects: ${ws().projects.map((x) => x.name).join(", ") || "none"}.`);
    if (useProject.getState().project) await saveNow();
    ws().patch({ error: null });
    await openProject(hit.folder);
    if (ws().error) throw new Error(ws().error!);
    return { opened: hit.name };
  }
  if (p.action === "create") {
    if (!p.name?.trim()) throw new Error("create needs a project name.");
    const settings = ProjectSettingsSchema.parse({
      ...(p.aspect ? { aspect: p.aspect } : {}),
      ...(p.resolution ? { resolution: p.resolution } : {}),
      ...(p.fps ? { fps: p.fps } : {}),
    });
    if (useProject.getState().project) await saveNow();
    ws().patch({ error: null });
    await createNewProject(p.name.trim(), settings);
    if (ws().error) throw new Error(ws().error!);
    return { created: useProject.getState().project?.name, format: `${settings.aspect} ${settings.resolution} ${settings.fps}fps` };
  }
  throw new Error("project_action: action must be list, open, create or save.");
}

/* ----------------------------- library ----------------------------- */

export async function libraryAction(payload: unknown): Promise<unknown> {
  const p = (payload ?? {}) as { action?: string; name?: string; object?: string; scene?: string };
  if (ws().status !== "ready") throw new Error("The workspace folder is not ready.");
  await refreshLibrary();
  await refreshSceneLibrary();
  const lib = useLibrary.getState();
  const find = (list: { folder: string; name: string }[], name?: string) => {
    if (!name) throw new Error("This needs a name.");
    const l = name.toLowerCase();
    const hit = list.find((x) => x.folder === name) ?? list.find((x) => x.name.toLowerCase() === l);
    if (!hit) throw new Error(`Not in the library: "${name}". Available: ${list.map((x) => x.name).join(", ") || "nothing saved yet"}.`);
    return hit;
  };
  const checked = (what: string) => {
    if (ws().error) throw new Error(ws().error!);
    return { done: what };
  };
  if (p.action === "list") return { characters: lib.entries.map((e) => e.name), scenes: lib.sceneEntries.map((e) => e.name) };
  needProject();
  ws().patch({ error: null });
  if (p.action === "save_character") {
    if (!p.object || !p.name) throw new Error("save_character needs object and name.");
    await saveToLibrary(findObject(p.object).id, p.name);
    return checked(`Saved character "${p.name}" to the library.`);
  }
  if (p.action === "save_scene") {
    if (!p.name) throw new Error("save_scene needs a name.");
    const project = useProject.getState().project!;
    const l = (p.scene ?? "").toLowerCase();
    const sc = p.scene ? project.scenes.find((s) => s.id === p.scene || s.name.toLowerCase() === l) : project.scenes.find((s) => s.id === useProject.getState().activeSceneId);
    if (!sc) throw new Error(`No scene "${p.scene}".`);
    await saveSceneToLibrary(sc.id, p.name);
    return checked(`Saved scene "${sc.name}" to the library as "${p.name}".`);
  }
  if (p.action === "add_character") {
    await placeFromLibrary(find(lib.entries, p.name).folder);
    return checked(`Added character "${p.name}" to the scene.`);
  }
  if (p.action === "add_scene") {
    await placeSceneFromLibrary(find(lib.sceneEntries, p.name).folder);
    return checked(`Added scene "${p.name}" to the project.`);
  }
  throw new Error("library_action: action must be list, save_character, save_scene, add_character or add_scene.");
}

/* ----------------------------- export ----------------------------- */

function exportStatus() {
  const j = useExportJob.getState();
  return {
    running: j.running,
    ...(j.progress ? { phase: j.progress.phase, frame: j.progress.frame, totalFrames: j.progress.totalFrames, percent: Math.round((j.progress.frame / Math.max(1, j.progress.totalFrames)) * 100), scene: j.progress.scene, elapsedSeconds: Math.round(j.progress.elapsed), etaSeconds: Math.round(j.progress.eta) } : {}),
    ...(j.result ? { done: true, file: j.result.path ?? j.result.name, megabytes: Math.round(j.result.bytes / 1048576 * 10) / 10, videoSeconds: Math.round(j.result.seconds * 10) / 10, tookSeconds: Math.round(j.result.tookSeconds), codecs: `${j.result.videoCodec} + ${j.result.audioCodec}` } : {}),
    ...(j.error ? { error: j.error } : {}),
  };
}

export async function exportAction(payload: unknown): Promise<unknown> {
  const p = (payload ?? {}) as { action?: string; quality?: string; scenes?: string[] };
  if (p.action === "status") return exportStatus();
  if (p.action === "cancel") {
    cancelExport();
    return { cancelled: true };
  }
  if (p.action !== "start") throw new Error("export_video: action must be start, status or cancel.");
  const project = needProject();
  if (useExportJob.getState().running) throw new Error("An export is already running. Use action status to watch it.");
  if (p.quality === "draft") useProject.getState().updateSettings({ resolution: "720p", fps: 24 });
  else if (p.quality === "final") useProject.getState().updateSettings({ resolution: "1080p", fps: 30 });
  let ids: string[] | undefined;
  if (p.scenes?.length) {
    ids = p.scenes.map((n) => {
      const l = n.toLowerCase();
      const s = project.scenes.find((x) => x.id === n || x.name.toLowerCase() === l);
      if (!s) throw new Error(`No scene "${n}". Scenes: ${project.scenes.map((x) => x.name).join(", ")}.`);
      return s.id;
    });
  }
  const now = useProject.getState().project!;
  const plan = makePlan(now, ids);
  void startExport(ids);
  // Give it a moment: unsupported browsers or missing WebGL fail right away.
  await new Promise((r) => setTimeout(r, 1500));
  const st = exportStatus();
  if ("error" in st && st.error) throw new Error(st.error);
  return { started: true, size: `${plan.width}x${plan.height}`, fps: plan.fps, frames: plan.totalFrames, note: "Keep the Cartoon Studio tab in front while it renders. Use export_video with action status to follow it.", ...st };
}
