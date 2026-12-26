import { useEffect, useRef } from "react";
import { Armchair, Box, Building2, Circle, Cylinder, Fence, House, Lamp, Mountain, Route, Sprout, Square, TreeDeciduous, TreePine, Triangle, type LucideIcon } from "lucide-react";
import type { PrimitiveKind } from "@cartoon/schema";
import { useObjects, useProject } from "../../store/project";
import { useAssets } from "../../store/assets";
import { useEditor } from "../../store/editor";
import { addModelToScene, addPrimitive, addProp } from "../../lib/objects";
import { PROP_LABEL } from "../../lib/presets";
import { placeSceneFromLibrary, refreshSceneLibrary } from "../../lib/sceneLibrary";
import { importModelsIntoProject, removeModelAsset } from "../../lib/projectIO";
import { placeFromLibrary, refreshLibrary } from "../../lib/characterLibrary";
import { useLibrary } from "../../store/library";
import { useWorkspace } from "../../store/workspace";

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="border-b border-border">
      <div className="flex items-center justify-between px-3 py-2.5 text-[13px] font-semibold uppercase tracking-wider text-white">
        <span className="border-l-[3px] border-accent pl-2">{title}</span>
        {action}
      </div>
      <div className="px-2 pb-3">{children}</div>
    </section>
  );
}

const smallBtn = "px-2.5 py-1 rounded-md bg-panel-2 border border-border hover:border-accent hover:bg-accent/25 text-white text-[13px] font-normal normal-case tracking-normal";
const tileBtn = "flex flex-col items-center gap-1 py-2 rounded-md bg-panel-2 border border-border text-[13px] text-white hover:border-accent hover:bg-accent/25";
const PROP_ICON: Record<string, LucideIcon> = { tree: TreeDeciduous, pine: TreePine, bush: Sprout, rock: Mountain, house: House, building: Building2, road: Route, lamp: Lamp, bench: Armchair, fence: Fence };
const SHAPE_ICON: Record<string, LucideIcon> = { box: Box, sphere: Circle, cylinder: Cylinder, cone: Triangle, plane: Square };
const PRIMITIVES: { kind: PrimitiveKind; label: string }[] = [
  { kind: "box", label: "Box" },
  { kind: "sphere", label: "Sphere" },
  { kind: "cylinder", label: "Cylinder" },
  { kind: "cone", label: "Cone" },
  { kind: "plane", label: "Plane" },
];

const mb = (n: number) => (n / 1048576).toFixed(1);

export default function LeftPanel() {
  const project = useProject((s) => s.project);
  const activeId = useProject((s) => s.activeSceneId);
  const addScene = useProject((s) => s.addScene);
  const selectScene = useProject((s) => s.selectScene);
  const updateObject = useProject((s) => s.updateObject);
  const objects = useObjects();

  const selectedId = useEditor((s) => s.selectedId);
  const select = useEditor((s) => s.select);

  const { models, importing, error, setError } = useAssets();
  const fileInput = useRef<HTMLInputElement>(null);
  const library = useLibrary((s) => s.entries);
  const sceneLibrary = useLibrary((s) => s.sceneEntries);
  const wsStatus = useWorkspace((s) => s.status);
  useEffect(() => {
    if (wsStatus === "ready") {
      void refreshLibrary();
      void refreshSceneLibrary();
    }
  }, [wsStatus]);

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = ""; // allow re-importing the same file
    if (!files.length) return;
    const added = await importModelsIntoProject(files);
    added.forEach((m) => addModelToScene(m));
  };

  return (
    <aside className="h-full overflow-y-auto bg-panel" aria-label="Assets and scenes">
      <Section title="Scenes" action={<button onClick={addScene} className={smallBtn}>+ Add</button>}>
        <ul className="space-y-0.5">
          {project?.scenes.map((sc) => (
            <li key={sc.id}>
              <button
                onClick={() => selectScene(sc.id)}
                className={`w-full flex justify-between items-center px-2 py-1.5 rounded text-left ${
                  sc.id === activeId ? "bg-accent/15 text-accent" : "hover:bg-panel-2"
                }`}
              >
                <span className="truncate">{sc.name}</span>
                <span className="text-muted text-xs">{sc.objects.length} obj · {sc.duration}s</span>
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Hierarchy">
        {objects.length === 0 ? (
          <p className="mx-1 my-1 rounded-md border border-dashed border-border px-3 py-3 text-white leading-relaxed">Empty scene. Click a prop or shape below, or import a model, to start.</p>
        ) : (
          <ul className="space-y-0.5">
            {objects.map((o) => (
              <li key={o.id} className="flex items-center">
                <button
                  onClick={() => select(o.id)}
                  className={`flex-1 min-w-0 px-2 py-1 rounded text-left truncate ${
                    o.id === selectedId ? "bg-accent/15 text-accent" : "hover:bg-panel-2"
                  } ${o.visible ? "" : "opacity-50"}`}
                >
                  {o.kind === "model" ? "◆" : o.kind === "prop" ? "▲" : "■"} {o.name}
                </button>
                <button
                  onClick={() => updateObject(o.id, { visible: !o.visible })}
                  title={o.visible ? "Hide" : "Show"}
                  aria-label={o.visible ? `Hide ${o.name}` : `Show ${o.name}`}
                  className="px-1.5 text-muted hover:text-text"
                >
                  {o.visible ? "👁" : "—"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Add prop">
        <div className="grid grid-cols-3 gap-1.5">
          {(Object.keys(PROP_LABEL) as (keyof typeof PROP_LABEL)[]).map((k) => (
            <button key={k} onClick={() => addProp(k)} className={tileBtn}>
              {(() => { const I = PROP_ICON[k]; return I ? <I size={20} /> : null; })()}
              {PROP_LABEL[k]}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Add shape">
        <div className="grid grid-cols-3 gap-1">
          {PRIMITIVES.map((p) => (
            <button key={p.kind} onClick={() => addPrimitive(p.kind)} className={tileBtn}>
              {(() => { const I = SHAPE_ICON[p.kind]; return I ? <I size={20} /> : null; })()}
              {p.label}
            </button>
          ))}
        </div>
      </Section>

      <Section
        title="Models"
        action={
          <button onClick={() => fileInput.current?.click()} className={smallBtn} disabled={!!importing}>
            Import GLB
          </button>
        }
      >
        <input ref={fileInput} type="file" accept=".glb,.gltf,.vrm" multiple hidden onChange={onPick} />

        {importing && (
          <div className="px-2 py-2" role="status">
            <div className="truncate text-muted">Importing {importing.name}…</div>
            <div className="mt-1 h-1.5 rounded bg-panel-2 overflow-hidden">
              <div className="h-full bg-accent transition-all" style={{ width: `${Math.round(importing.progress * 100)}%` }} />
            </div>
          </div>
        )}

        {error && (
          <div className="mx-2 my-2 rounded border border-red-500/40 bg-red-500/10 p-2 text-red-300 whitespace-pre-wrap" role="alert">
            {error}
            <button onClick={() => setError(null)} className="ml-2 underline">dismiss</button>
          </div>
        )}

        {models.length === 0 && !importing ? (
          <p className="px-2 py-2 text-muted leading-relaxed">
            Import a rigged .glb character or a background (or drop a file on
            the viewport). Imported files are copied into your project folder (Characters/).
          </p>
        ) : (
          <ul className="space-y-1">
            {models.map((m) => (
              <li key={m.id} className="rounded border border-border bg-bg/40 p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium" title={m.name}>{m.name}</span>
                  <span className="flex gap-1">
                    <button onClick={() => addModelToScene(m)} className={smallBtn}>Place</button>
                    <button onClick={() => void removeModelAsset(m.id)} className={smallBtn} title="Delete from project (only if unused)" aria-label={`Remove ${m.name}`}>✕</button>
                  </span>
                </div>
                <div className="mt-1 text-xs text-muted leading-relaxed">
                  {mb(m.bytes)} MB · {m.meshes} meshes · {m.bones} bones
                  <br />
                  {m.morphTargets.length} morph targets · {m.animations.length} animations
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Scene library">
        {sceneLibrary.length === 0 ? (
          <p className="px-2 py-2 text-muted leading-relaxed">
            Save a scene from the Scene tab in the right panel to reuse it in any project.
          </p>
        ) : (
          <ul className="space-y-1">
            {sceneLibrary.map((c) => (
              <li key={c.folder} className="flex items-center justify-between gap-2 rounded border border-border bg-bg/40 px-2 py-1.5">
                <span className="truncate" title={c.problem}>{c.problem ? "⚠ " : ""}{c.name}</span>
                <button className={smallBtn} disabled={!!c.problem} onClick={() => void placeSceneFromLibrary(c.folder)}>Add</button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Character library">
        {library.length === 0 ? (
          <p className="px-2 py-2 text-muted leading-relaxed">
            Characters you save from the Character workspace appear here and can be used in any project.
          </p>
        ) : (
          <ul className="space-y-1">
            {library.map((c) => (
              <li key={c.folder} className="flex items-center justify-between gap-2 rounded border border-border bg-bg/40 px-2 py-1.5">
                <span className="truncate" title={c.problem}>{c.problem ? "⚠ " : ""}{c.name}</span>
                <button className={smallBtn} disabled={!!c.problem} onClick={() => void placeFromLibrary(c.folder)}>Add</button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </aside>
  );
}
