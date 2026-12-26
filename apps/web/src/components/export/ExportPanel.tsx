import { useEffect, useRef, useState } from "react";
import { frameSize, type AspectRatio, type Resolution } from "@cartoon/schema";
import { formatTimecode } from "../../lib/format";
import { cancelExport, setPreviewCanvas, startExport } from "../../lib/render/runExport";
import { exportZip } from "../../lib/projectIO";
import { canExportInBrowser } from "../../lib/render/exporter";
import { makePlan } from "../../lib/render/plan";
import { useExportJob } from "../../store/exportJob";
import { useActiveScene, useProject } from "../../store/project";

const field = "bg-bg border border-border rounded px-2 py-1 text-text focus:outline-none focus:border-accent";
const btn = "px-2 py-1 rounded bg-panel-2 border border-border hover:border-accent hover:bg-accent/25 text-xs disabled:opacity-40";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border px-3 py-2">
      <h3 className="py-1 border-l-[3px] border-accent pl-2 text-[13px] font-semibold uppercase tracking-wider text-white">{title}</h3>
      {children}
    </section>
  );
}

const fmt = (s: number) => {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};

function SettingsSection() {
  const settings = useProject((s) => s.project?.settings);
  const update = useProject((s) => s.updateSettings);
  const running = useExportJob((s) => s.running);
  if (!settings) return null;
  const size = frameSize(settings.resolution, settings.aspect);
  return (
    <Section title="Video format">
      <div className="space-y-2">
        <div className="flex gap-1">
          <button className={btn} disabled={running} onClick={() => update({ resolution: "720p", fps: 24 })} title="Quick test render">Draft · 720p 24fps</button>
          <button className={btn} disabled={running} onClick={() => update({ resolution: "1080p", fps: 30 })} title="YouTube-ready">Final · 1080p 30fps</button>
        </div>
        <label className="flex items-center gap-2"><span className="w-20 text-muted">Shape</span>
          <select aria-label="Aspect" className={`${field} flex-1`} disabled={running} value={settings.aspect} onChange={(e) => update({ aspect: e.target.value as AspectRatio })}>
            <option value="16:9">16:9 YouTube</option>
            <option value="9:16">9:16 Shorts</option>
          </select>
        </label>
        <label className="flex items-center gap-2"><span className="w-20 text-muted">Quality</span>
          <select aria-label="Resolution" className={`${field} flex-1`} disabled={running} value={settings.resolution} onChange={(e) => update({ resolution: e.target.value as Resolution })}>
            <option value="720p">720p</option>
            <option value="1080p">1080p</option>
          </select>
        </label>
        <label className="flex items-center gap-2"><span className="w-20 text-muted">Frame rate</span>
          <select aria-label="Frame rate" className={`${field} flex-1`} disabled={running} value={settings.fps} onChange={(e) => update({ fps: Number(e.target.value) as 24 | 30 | 60 })}>
            <option value={24}>24 fps</option>
            <option value={30}>30 fps</option>
            <option value={60}>60 fps (slower)</option>
          </select>
        </label>
        <div className="text-muted">Output: {size.width} × {size.height}</div>
      </div>
    </Section>
  );
}

function ScenesSection() {
  const project = useProject((s) => s.project);
  const move = useProject((s) => s.moveScene);
  const update = useProject((s) => s.updateScene);
  const setActive = useProject((s) => s.selectScene);
  const active = useProject((s) => s.activeSceneId);
  if (!project) return null;
  const plan = makePlan(project);
  return (
    <Section title="Scenes in the video (in order)">
      <ol className="space-y-1">
        {project.scenes.map((sc, i) => (
          <li key={sc.id} className={`rounded border p-1.5 ${sc.id === active ? "border-accent/60" : "border-border"}`}>
            <div className="flex items-center gap-1">
              <span className="w-5 text-muted tabular-nums">{i + 1}</span>
              <button className="flex-1 min-w-0 text-left truncate hover:text-accent" onClick={() => setActive(sc.id)} title="Open this scene">{sc.name}</button>
              <span className="text-muted tabular-nums">{sc.duration}s</span>
              <button className={btn} aria-label={`Move ${sc.name} earlier`} disabled={i === 0} onClick={() => move(sc.id, -1)}>↑</button>
              <button className={btn} aria-label={`Move ${sc.name} later`} disabled={i === project.scenes.length - 1} onClick={() => move(sc.id, 1)}>↓</button>
            </div>
            <label className="mt-1 flex items-center gap-2 pl-6 text-muted">
              Then
              <select
                aria-label={`Transition after ${sc.name}`}
                className={`${field} py-0.5`}
                value={sc.transition.type}
                onChange={(e) => update(sc.id, { transition: { ...sc.transition, type: e.target.value as "cut" | "fade" } })}
              >
                <option value="cut">cut</option>
                <option value="fade">fade through black</option>
              </select>
              {sc.transition.type === "fade" && (
                <input
                  type="number"
                  aria-label={`Fade seconds after ${sc.name}`}
                  min={0.2}
                  max={4}
                  step={0.1}
                  className={`${field} w-16 py-0.5`}
                  value={sc.transition.duration}
                  onChange={(e) => {
                    const n = e.target.valueAsNumber;
                    if (Number.isFinite(n)) update(sc.id, { transition: { ...sc.transition, duration: Math.min(4, Math.max(0.2, n)) } });
                  }}
                />
              )}
            </label>
          </li>
        ))}
      </ol>
      <div className="mt-1 text-muted">Total {fmt(plan.totalSeconds)} · {plan.totalFrames} frames</div>
    </Section>
  );
}

function RenderSection() {
  const { running, progress, result, error } = useExportJob();
  const project = useProject((s) => s.project);
  const scene = useActiveScene();
  const preview = useRef<HTMLCanvasElement>(null);
  const [scope, setScope] = useState<"all" | "scene">("all");
  const unsupported = canExportInBrowser();
  useEffect(() => {
    setPreviewCanvas(preview.current);
    return () => setPreviewCanvas(null);
  }, [running]);
  if (!project) return null;
  const plan = makePlan(project, scope === "scene" && scene ? [scene.id] : undefined);
  const pct = progress ? Math.round((progress.frame / Math.max(1, progress.totalFrames)) * 100) : 0;

  return (
    <Section title="Render MP4 in this browser">
      {unsupported && <p className="mb-2 text-yellow-300">{unsupported}</p>}
      <div className="space-y-2">
        <div className="flex gap-3 text-muted">
          <label className="flex items-center gap-1"><input type="radio" checked={scope === "all"} disabled={running} onChange={() => setScope("all")} /> Whole video</label>
          <label className="flex items-center gap-1"><input type="radio" checked={scope === "scene"} disabled={running} onChange={() => setScope("scene")} /> Only "{scene?.name}"</label>
        </div>
        <div className="text-muted">{plan.width}×{plan.height} · {plan.fps} fps · {fmt(plan.totalSeconds)} · {plan.totalFrames} frames</div>
        {!running ? (
          <button className="px-3 py-1.5 rounded bg-accent text-black font-medium disabled:opacity-40" disabled={!!unsupported} onClick={() => void startExport(scope === "scene" && scene ? [scene.id] : undefined)}>
            Export MP4
          </button>
        ) : (
          <button className="px-3 py-1.5 rounded bg-red-500 text-white font-medium" onClick={cancelExport}>Cancel</button>
        )}
        {running && (
          <div className="space-y-1" aria-live="polite">
            <div className="h-2 rounded bg-bg border border-border overflow-hidden"><div className="h-full bg-accent" style={{ width: `${pct}%` }} /></div>
            <div className="text-muted tabular-nums">
              {progress?.phase === "audio" ? "Mixing audio…" : progress?.phase === "finishing" ? "Finishing the file…" : `${pct}% · frame ${progress?.frame ?? 0}/${plan.totalFrames} · ${progress?.scene ?? ""}`}
              {progress && progress.eta > 0 && ` · about ${fmt(progress.eta)} left`}
            </div>
            <p className="text-muted leading-relaxed">Keep this tab in front (do not minimise it) and your PC awake. Other apps, especially games, slow this down.</p>
          </div>
        )}
        <canvas ref={preview} className={`w-full rounded border border-border ${running ? "" : "hidden"}`} aria-label="Render preview" />
        {error && <p role="alert" className="text-red-400 whitespace-pre-wrap">{error}</p>}
        {result && (
          <div className="rounded border border-border p-2 space-y-2">
            <div className="text-green-400">Done in {fmt(result.tookSeconds)}: {result.name}</div>
            <video src={result.url} controls className="w-full rounded bg-black" aria-label="Exported video" />
            <div className="text-muted">
              {(result.bytes / 1e6).toFixed(1)} MB · {formatTimecode(result.seconds, 30)} · {result.videoCodec.startsWith("avc") ? "H.264" : result.videoCodec} + {result.audioCodec === "none" ? "no audio" : result.audioCodec.toUpperCase()}
              {result.path && <> · saved as <b>{result.path}</b> in the project folder</>}
            </div>
            {result.audioCodec === "opus" && <p className="text-yellow-300">This browser cannot encode AAC, so the audio is Opus. YouTube accepts it, but some editors do not.</p>}
            <a className={`${btn} inline-block`} href={result.url} download={result.name}>Download MP4</a>
          </div>
        )}
      </div>
    </Section>
  );
}

function ActionsSection() {
  return (
    <Section title="Render without your PC (GitHub Actions)">
      <p className="text-muted leading-relaxed">
        Slower (no GPU on GitHub) but your PC stays free. 1) Export the project as ZIP, 2) put the project folder in your repository under <code>projects/</code> and push,
        3) run the "Render project" workflow, 4) download the MP4 from the run's Artifacts. The repository is public, so only use assets you may share.
        Details in docs/RENDERING.md.
      </p>
      <button className={`${btn} mt-2`} onClick={() => void exportZip()}>Export project as ZIP</button>
    </Section>
  );
}

export default function ExportPanel() {
  return (
    <aside className="h-full overflow-y-auto bg-panel" aria-label="Export">
      <SettingsSection />
      <ScenesSection />
      <RenderSection />
      <ActionsSection />
    </aside>
  );
}
