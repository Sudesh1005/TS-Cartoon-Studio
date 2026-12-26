import { useState } from "react";
import { frameSize, type AspectRatio, type Resolution, type SceneObject } from "@cartoon/schema";
import { useActiveScene, useObjects, useProject } from "../../store/project";
import ScenePanel from "../scene/ScenePanel";
import { useAssets } from "../../store/assets";
import { useEditor } from "../../store/editor";
import { deleteSelected, duplicateSelected } from "../../lib/objects";
import { editTransform } from "../../lib/animation/edit";
import { usePose } from "../../lib/animation/hooks";
import KeyButton from "./KeyButton";

const inputCls =
  "w-full bg-bg border border-border rounded px-2 py-1 text-text focus:outline-none focus:border-accent";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2 py-1">
      <span className="w-24 shrink-0 text-muted">{label}</span>
      {children}
    </label>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border px-3 py-2">
      <h3 className="py-1 border-l-[3px] border-accent pl-2 text-[13px] font-semibold uppercase tracking-wider text-white">{title}</h3>
      {children}
    </section>
  );
}

const RAD = Math.PI / 180;
const round = (n: number) => Math.round(n * 1000) / 1000;

/** Three number boxes for a Vec3. `unit` converts display <-> stored value. */
function Vec3Input({
  label,
  value,
  unit = 1,
  onChange,
  keyOf,
}: {
  keyOf?: { objectId: string; channel: string };
  label: string;
  value: [number, number, number];
  unit?: number;
  onChange: (v: [number, number, number]) => void;
}) {
  return (
    <div className="flex items-center gap-1 py-1">
      {keyOf ? <KeyButton objectId={keyOf.objectId} channel={keyOf.channel} value={value} /> : <span className="w-5" />}
      <span className="w-14 shrink-0 text-muted">{label}</span>
      {(["x", "y", "z"] as const).map((axis, i) => (
        <input
          key={axis}
          aria-label={`${label} ${axis}`}
          type="number"
          step="any"
          className={`${inputCls} min-w-0 px-1`}
          value={round(value[i]! / unit)}
          onChange={(e) => {
            const n = e.target.valueAsNumber;
            if (!Number.isFinite(n)) return;
            const next: [number, number, number] = [...value];
            next[i] = n * unit;
            onChange(next);
          }}
        />
      ))}
    </div>
  );
}

function ObjectProperties({ obj }: { obj: SceneObject }) {
  const update = useProject((s) => s.updateObject);
  // Same key => rapid typing becomes a single undo step.
  const set = (patch: Partial<SceneObject>, key: string) => update(obj.id, patch, `${obj.id}:${key}`);
  const info = useAssets((s) => s.models.find((m) => m.id === obj.assetId));
  const pose = usePose(obj.id);
  const shown = { position: pose?.position ?? obj.position, rotation: pose?.rotation ?? obj.rotation, scale: pose?.scale ?? obj.scale };
  const setT = (patch: Parameters<typeof editTransform>[1], key: string) => editTransform(obj.id, patch, { key: `${obj.id}:${key}` });

  return (
    <Group title={`Selected: ${obj.name}`}>
      <Field label="Name">
        <input
          className={inputCls}
          key={obj.id}
          defaultValue={obj.name}
          onBlur={(e) => e.target.value.trim() && set({ name: e.target.value.trim() }, "name")}
        />
      </Field>
      <Vec3Input label="Position" value={shown.position} keyOf={{ objectId: obj.id, channel: "position" }} onChange={(v) => setT({ position: v }, "pos")} />
      <Vec3Input label="Rotation°" value={shown.rotation} unit={RAD} keyOf={{ objectId: obj.id, channel: "rotation" }} onChange={(v) => setT({ rotation: v }, "rot")} />
      <Vec3Input label="Scale" value={shown.scale} keyOf={{ objectId: obj.id, channel: "scale" }} onChange={(v) => setT({ scale: v }, "scl")} />
      {obj.kind === "model" && info && info.height > 0 && (
        <Field label="Height (m)">
          <input
            type="number"
            min={0.01}
            step="0.1"
            className={inputCls}
            aria-label="Height"
            value={round(info.height * obj.scale[1])}
            onChange={(e) => {
              const h = e.target.valueAsNumber;
              if (!Number.isFinite(h) || h <= 0) return;
              const k = h / info.height;
              set({ scale: [k, k, k] }, "height");
            }}
          />
        </Field>
      )}
      {obj.kind !== "model" && (
        <Field label="Color">
          <input
            type="color"
            className="h-7 w-full bg-bg border border-border rounded"
            value={obj.color}
            onChange={(e) => set({ color: e.target.value }, "color")}
          />
        </Field>
      )}
      <div className="flex gap-2 pt-2">
        <button onClick={duplicateSelected} className="flex-1 py-1 rounded bg-panel-2 border border-border hover:border-accent hover:bg-accent/25">Duplicate</button>
        <button onClick={deleteSelected} className="flex-1 py-1 rounded bg-panel-2 hover:bg-red-500/30 text-red-300">Delete</button>
      </div>
    </Group>
  );
}

type Tab = "object" | "scene" | "project";
const TABS: { id: Tab; label: string }[] = [
  { id: "object", label: "Object" },
  { id: "scene", label: "Scene" },
  { id: "project", label: "Project" },
];

export default function Inspector() {
  const project = useProject((s) => s.project);
  const rename = useProject((s) => s.rename);
  const updateSettings = useProject((s) => s.updateSettings);
  const scene = useActiveScene();
  const objects = useObjects();
  const selectedId = useEditor((s) => s.selectedId);
  const selected = objects.find((o) => o.id === selectedId) ?? null;
  const [tab, setTab] = useState<Tab>("object");

  if (!project) return null;
  const { settings } = project;
  const size = frameSize(settings.resolution, settings.aspect);

  return (
    <aside className="h-full flex flex-col bg-panel" aria-label="Properties">
      <div className="flex border-b-2 border-border px-2 shrink-0" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2.5 text-sm font-semibold border-b-[3px] ${tab === t.id ? "border-accent text-accent bg-panel-2/60" : "border-transparent text-white hover:bg-panel-2/60"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {tab === "object" &&
          (selected ? (
            <ObjectProperties obj={selected} />
          ) : (
            <Group title="Selection">
              <p className="text-muted leading-relaxed">
                Nothing selected. Click an object in the viewport or the hierarchy to edit it.
              </p>
            </Group>
          ))}

        {tab === "scene" && scene && <ScenePanel scene={scene} />}

        {tab === "project" && (
          <Group title="Project">
            <Field label="Name">
              <input className={inputCls} defaultValue={project.name} key={project.id} onBlur={(e) => rename(e.target.value)} />
            </Field>
            <Field label="Aspect">
              <select className={inputCls} value={settings.aspect} onChange={(e) => updateSettings({ aspect: e.target.value as AspectRatio })}>
                <option value="16:9">16:9 (YouTube)</option>
                <option value="9:16">9:16 (Shorts)</option>
              </select>
            </Field>
            <Field label="Resolution">
              <select className={inputCls} value={settings.resolution} onChange={(e) => updateSettings({ resolution: e.target.value as Resolution })}>
                <option value="720p">720p</option>
                <option value="1080p">1080p</option>
              </select>
            </Field>
            <Field label="Frame rate">
              <select className={inputCls} value={settings.fps} onChange={(e) => updateSettings({ fps: Number(e.target.value) as 24 | 30 | 60 })}>
                <option value={24}>24 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </Field>
            <p className="pt-1 text-muted">Output: {size.width} × {size.height}</p>
          </Group>
        )}
      </div>
    </aside>
  );
}
