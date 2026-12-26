import { useExportJob } from "../../store/exportJob";
import { useProject } from "../../store/project";
import { useWorkspace } from "../../store/workspace";
import { saveToExports } from "../projectIO";
import { canExportInBrowser, exportVideo } from "./exporter";
import { makePlan } from "./plan";

let previewTarget: HTMLCanvasElement | null = null;
/** The Export panel registers a small canvas here to show progress frames. */
export function setPreviewCanvas(c: HTMLCanvasElement | null): void {
  previewTarget = c;
}

const job = () => useExportJob.getState();

export function cancelExport(): void {
  job().abort?.abort();
}

/** Render the whole video (or just the listed scenes) in this browser and save it to Exports/. */
export async function startExport(sceneIds?: string[]): Promise<void> {
  const project = useProject.getState().project;
  if (!project || job().running) return;
  const unsupported = canExportInBrowser();
  if (unsupported) {
    job().patch({ error: unsupported });
    return;
  }
  const plan = makePlan(project, sceneIds);
  if (plan.totalFrames === 0) {
    job().patch({ error: "There is nothing to export: no scenes." });
    return;
  }
  if (job().result) URL.revokeObjectURL(job().result!.url);
  const ac = new AbortController();
  job().patch({ running: true, error: null, result: null, progress: null, stage: null, abort: ac, stageSize: { width: plan.width, height: plan.height } });
  const t0 = performance.now();
  try {
    // The stage mounts as soon as stageSize is set; wait for it to report in.
    const stage = await new Promise<NonNullable<ReturnType<typeof job>["stage"]>>((resolve, reject) => {
      const t = setTimeout(() => { unsub(); reject(new Error("The 3D stage could not start (is WebGL available?).")); }, 15000);
      const unsub = useExportJob.subscribe((s) => {
        if (s.stage) { clearTimeout(t); unsub(); resolve(s.stage); }
        else if (ac.signal.aborted) { clearTimeout(t); unsub(); reject(new DOMException("cancelled", "AbortError")); }
      });
    });
    const res = await exportVideo({
      project,
      plan,
      stage,
      signal: ac.signal,
      onProgress: (progress) => job().patch({ progress }),
      onFrame: (c) => {
        const p = previewTarget;
        if (!p) return;
        const g = p.getContext("2d");
        if (!g) return;
        p.width = 320;
        p.height = Math.round((320 * c.height) / c.width);
        g.drawImage(c, 0, 0, p.width, p.height);
      },
    });
    const one = sceneIds && sceneIds.length === 1 ? project.scenes.find((s) => s.id === sceneIds[0])?.name : undefined;
    const base = one ? `${project.name}_${one}` : project.name;
    const path = await saveToExports(res.blob, base, "mp4");
    job().patch({
      result: {
        url: URL.createObjectURL(res.blob),
        name: path?.split("/").pop() ?? `${base}.mp4`,
        bytes: res.blob.size,
        seconds: res.seconds,
        audioCodec: res.audioCodec,
        videoCodec: res.videoCodec,
        path,
        tookSeconds: (performance.now() - t0) / 1000,
      },
    });
  } catch (e) {
    if ((e as DOMException)?.name === "AbortError") useWorkspace.getState().patch({ notice: "Export cancelled." });
    else job().patch({ error: e instanceof Error ? e.message : String(e) });
  } finally {
    job().patch({ running: false, stageSize: null, stage: null, abort: null });
  }
}
