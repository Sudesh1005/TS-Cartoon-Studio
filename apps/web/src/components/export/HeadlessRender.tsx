import { useCallback, useEffect, useState } from "react";
import { unzipSync } from "fflate";
import { parseProject, type Project } from "@cartoon/schema";
import { decodeFile, setBuffer } from "../../lib/audio/buffers";
import { parseModelBuffer, type ModelInfo } from "../../lib/models";
import { renderProjectAudio } from "../../lib/render/audio";
import { compose } from "../../lib/render/compose";
import { loadCaptionFont } from "../../lib/captions";
import { frameInfo, makePlan, type ExportPlan } from "../../lib/render/plan";
import { bufferToWav } from "../../lib/audio/wav";
import { loadTexture } from "../../lib/textures";
import { useAssets } from "../../store/assets";
import { useProject } from "../../store/project";
import RenderStage, { type StageApi } from "./RenderStage";

/**
 * Render mode (open the app with ?render=1). No editor: it loads a project ZIP from /__project.zip,
 * and offers window.__render for a script (headless Chrome) to pull frames and audio from.
 * This is what runs on GitHub Actions. It uses the same scene components and the same plan as the
 * in-browser export, so both give the same video.
 */
interface RenderApi {
  ready: Promise<{ width: number; height: number; fps: number; totalFrames: number; seconds: number; scenes: { name: string; frames: number }[] }>;
  frame: (i: number, mime?: "image/jpeg" | "image/png", quality?: number) => Promise<string>;
  audio: () => Promise<string | null>;
}

const b64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
};

async function loadProjectZip(url: string): Promise<Project> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load the project (${res.status}).`);
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
  // The ZIP may have the project folder as its single top-level directory.
  const names = Object.keys(files);
  const pj = names.find((n) => /(^|\/)project\.json$/.test(n));
  if (!pj) throw new Error("project.json not found in the project ZIP.");
  const root = pj.slice(0, pj.length - "project.json".length);
  const parsed = parseProject(JSON.parse(new TextDecoder().decode(files[pj])));
  if (!parsed.ok) throw new Error(`project.json is invalid: ${parsed.error}`);
  const project = parsed.project;

  const models: ModelInfo[] = [];
  for (const a of project.assets) {
    const data = files[root + a.path];
    if (!data) throw new Error(`Missing file in the project: ${a.path}`);
    const blob = new Blob([data as BlobPart]);
    if (a.kind === "model") models.push(await parseModelBuffer(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, a.path.split("/").pop()!, { id: a.id, bytes: data.length }));
    else if (a.kind === "texture") await loadTexture(a.id, blob);
    else if (a.kind === "audio") setBuffer(a.id, await decodeFile(blob));
  }
  useAssets.getState().setModels(models);
  useAssets.getState().setTextures(project.assets.filter((a) => a.kind === "texture").map((a) => ({ id: a.id, name: a.path.split("/").pop()! })));
  useProject.getState().loadProject(project);
  return project;
}

export default function HeadlessRender() {
  const [state, setState] = useState<{ project: Project; plan: ExportPlan } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<StageApi | null>(null);
  const onReady = useCallback((a: StageApi | null) => setStage(a), []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const sceneIds = params.get("scenes")?.split(",").filter(Boolean);
    loadProjectZip(params.get("zip") ?? "/__project.zip")
      .then((project) => {
        // Optional overrides from the command line.
        const res = params.get("res");
        const fps = Number(params.get("fps"));
        const next: Project = { ...project, settings: { ...project.settings, ...(res === "720p" || res === "1080p" ? { resolution: res } : {}), ...([24, 30, 60].includes(fps) ? { fps: fps as 24 | 30 | 60 } : {}) } };
        setState({ project: next, plan: makePlan(next, sceneIds) });
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  // One promise for the whole page life, so a script that grabbed it early still gets the answer.
  const [gate] = useState(() => {
    let resolve!: (v: Awaited<RenderApi["ready"]>) => void;
    let reject!: (e: Error) => void;
    const ready = new Promise<Awaited<RenderApi["ready"]>>((res, rej) => ((resolve = res), (reject = rej)));
    ready.catch(() => undefined);
    return { ready, resolve, reject };
  });

  useEffect(() => {
    const { ready, resolve, reject } = gate;
    const out = document.createElement("canvas");
    const api: RenderApi = {
      ready,
      frame: async (i, mime = "image/jpeg", quality = 0.95) => {
        if (!state || !stage) throw new Error("not ready");
        await loadCaptionFont();
        const { project, plan } = state;
        const info = frameInfo(plan, i, (id) => project.scenes.find((s) => s.id === id)!.transition);
        const ps = plan.scenes[info.sceneIndex]!;
        const frameScene = project.scenes.find((s) => s.id === ps.sceneId)!;
        const picture = await stage.renderFrame(frameScene, info.t);
        out.width = plan.width;
        out.height = plan.height;
        compose(out, picture, info.black, { scene: frameScene, t: info.t, style: project.settings.captions }, frameScene.look.grade);
        return out.toDataURL(mime, quality).split(",")[1]!;
      },
      audio: async () => {
        if (!state) throw new Error("not ready");
        const { project, plan } = state;
        if (!project.scenes.some((s) => plan.scenes.some((p) => p.sceneId === s.id) && s.audioClips.length)) return null;
        const buf = await renderProjectAudio(project, plan);
        return b64(new Uint8Array(await bufferToWav(buf).arrayBuffer()));
      },
    };
    (window as unknown as { __render: RenderApi }).__render = api;
    if (error) reject(new Error(error));
    else if (state && stage) {
      const { plan } = state;
      resolve({ width: plan.width, height: plan.height, fps: plan.fps, totalFrames: plan.totalFrames, seconds: plan.totalSeconds, scenes: plan.scenes.map((s) => ({ name: s.name, frames: s.frames })) });
    }
  }, [state, stage, error, gate]);

  if (error) return <pre style={{ color: "#f88", padding: 16 }}>Render error: {error}</pre>;
  if (!state) return <div style={{ color: "#aaa", padding: 16 }}>Loading project…</div>;
  return (
    <div style={{ color: "#aaa", padding: 16 }}>
      Render mode: {state.plan.width}×{state.plan.height} · {state.plan.totalFrames} frames
      <RenderStage width={state.plan.width} height={state.plan.height} onReady={onReady} />
    </div>
  );
}
