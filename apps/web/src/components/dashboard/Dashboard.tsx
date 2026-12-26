import { useRef, useState } from "react";
import { CaptionStyleSchema, frameSize, type AspectRatio, type Resolution } from "@cartoon/schema";
import { useWorkspace } from "../../store/workspace";
import { fsSupported } from "../../lib/fs/workspace";
import {
  chooseWorkspace,
  createNewProject,
  importZip,
  openProject,
  reconnectWorkspace,
} from "../../lib/projectIO";

const inputCls =
  "w-full bg-bg border border-border rounded px-3 py-2 text-text focus:outline-none focus:border-accent";

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString();
}

export default function Dashboard() {
  const { status, root, projects, busy, error } = useWorkspace();
  const [name, setName] = useState("My First Story");
  const [aspect, setAspect] = useState<AspectRatio>("16:9");
  const [resolution, setResolution] = useState<Resolution>("720p");
  const [fps, setFps] = useState<24 | 30 | 60>(30);
  const [formError, setFormError] = useState("");
  const zipInput = useRef<HTMLInputElement>(null);

  const size = frameSize(resolution, aspect);
  const ready = status === "ready";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setFormError("Project name is required.");
    if (name.length > 120) return setFormError("Project name is too long (max 120).");
    setFormError("");
    void createNewProject(name, { fps, aspect, resolution, captions: CaptionStyleSchema.parse({}) });
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto w-full max-w-4xl grid md:grid-cols-2 gap-6">
        <div className="space-y-4">
          <h1 className="text-3xl font-semibold">
            <span className="text-accent">TS</span> Cartoon Studio
          </h1>
          <p className="text-muted leading-relaxed">
            Free, browser-based 3D cartoon animation. Your projects, models and
            videos are saved as normal files in a folder on your own computer.
          </p>

          {/* Workspace folder */}
          <div className="rounded border border-border bg-panel p-4 space-y-3">
            <h2 className="text-[13px] font-semibold uppercase tracking-wider text-white">Workspace folder</h2>

            {!fsSupported() && (
              <p className="text-red-300" role="alert">
                This browser cannot save to a folder. Please use Chrome or Edge on a computer.
              </p>
            )}

            {status === "loading" && <p className="text-muted">Checking saved folder…</p>}

            {status === "none" && fsSupported() && (
              <>
                <p className="text-muted leading-relaxed">
                  Pick (or create) a folder, for example <b>CartoonStudio</b>. Projects are stored
                  inside it in <code>Projects/&lt;name&gt;/</code>.
                </p>
                <button onClick={() => void chooseWorkspace()} disabled={!!busy} className="w-full rounded bg-accent text-black font-medium py-2 hover:brightness-110 disabled:opacity-50">
                  Choose folder
                </button>
              </>
            )}

            {status === "needs-permission" && (
              <>
                <p className="text-muted leading-relaxed">
                  Your folder <b className="text-text">{root?.name}</b> is remembered. Chrome needs
                  your permission again after a restart.
                </p>
                <button onClick={() => void reconnectWorkspace()} disabled={!!busy} className="w-full rounded bg-accent text-black font-medium py-2 hover:brightness-110 disabled:opacity-50">
                  Allow access to {root?.name}
                </button>
              </>
            )}

            {ready && (
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">
                  📁 <b>{root?.name}</b>
                </span>
                <button onClick={() => void chooseWorkspace()} className="shrink-0 px-2 py-1 rounded bg-panel-2 border border-border hover:border-accent hover:bg-accent/25">
                  Change
                </button>
              </div>
            )}
          </div>

          {/* Projects */}
          <div className="rounded border border-border bg-panel p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold uppercase tracking-wider text-white">Projects</h2>
              <button
                onClick={() => zipInput.current?.click()}
                disabled={!ready || !!busy}
                className="px-2 py-1 rounded bg-panel-2 border border-border hover:border-accent hover:bg-accent/25 disabled:opacity-40"
              >
                Restore from ZIP
              </button>
              <input
                ref={zipInput}
                type="file"
                accept=".zip"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void importZip(f);
                }}
              />
            </div>

            {!ready ? (
              <p className="text-muted">Choose a workspace folder to see your projects.</p>
            ) : projects.length === 0 ? (
              <p className="text-muted">No projects yet. Create one on the right.</p>
            ) : (
              <ul className="space-y-1 max-h-72 overflow-y-auto">
                {projects.map((p) => (
                  <li key={p.folder}>
                    <button
                      onClick={() => void openProject(p.folder)}
                      disabled={!!busy}
                      title={p.problem}
                      className="w-full text-left px-3 py-2 rounded hover:bg-panel-2 disabled:opacity-50"
                    >
                      <div className="truncate font-medium">{p.name}</div>
                      <div className="text-xs text-muted">
                        {p.problem ? <span className="text-red-300">Damaged project.json</span> : when(p.updatedAt)}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <form onSubmit={submit} className="rounded border border-border bg-panel p-5 space-y-4 h-fit">
          <h2 className="text-lg font-medium">New project</h2>

          <label className="block space-y-1">
            <span className="text-muted">Name</span>
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
          </label>

          <div className="grid grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-muted">Format</span>
              <select className={inputCls} value={aspect} onChange={(e) => setAspect(e.target.value as AspectRatio)}>
                <option value="16:9">16:9 YouTube</option>
                <option value="9:16">9:16 Shorts</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-muted">Quality</span>
              <select className={inputCls} value={resolution} onChange={(e) => setResolution(e.target.value as Resolution)}>
                <option value="720p">720p</option>
                <option value="1080p">1080p</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-muted">FPS</span>
              <select className={inputCls} value={fps} onChange={(e) => setFps(Number(e.target.value) as 24 | 30 | 60)}>
                <option value={24}>24</option>
                <option value={30}>30</option>
                <option value={60}>60</option>
              </select>
            </label>
          </div>

          <p className="text-muted">Output: {size.width} × {size.height}</p>
          {formError && <p className="text-red-400" role="alert">{formError}</p>}

          <button
            type="submit"
            disabled={!ready || !!busy}
            title={ready ? "" : "Choose a workspace folder first"}
            className="w-full rounded bg-accent text-black font-medium py-2 hover:brightness-110 disabled:opacity-40"
          >
            {ready ? "Create project" : "Choose a workspace folder first"}
          </button>
        </form>
      </div>

      {(busy || error) && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 max-w-xl rounded border border-border bg-panel-2 px-4 py-2 shadow-lg" role={error ? "alert" : "status"}>
          {busy ? <span>{busy}</span> : <span className="text-red-300 whitespace-pre-wrap">{error}</span>}
        </div>
      )}
    </div>
  );
}
