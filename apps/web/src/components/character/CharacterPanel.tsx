import { useRef, useState } from "react";
import type { CharacterState, SceneObject } from "@cartoon/schema";
import { useAssets } from "../../store/assets";
import { useEditor } from "../../store/editor";
import { useObjects, useProject } from "../../store/project";
import { buildReport, jawBonesOf, mouthMorphsOf } from "../../lib/modelReport";
import { importTextureIntoProject } from "../../lib/projectIO";
import { saveToLibrary } from "../../lib/characterLibrary";
import type { ModelInfo } from "../../lib/models";
import { usePose } from "../../lib/animation/hooks";
import { baseValueOf, isAnimated, keyIfAnimated } from "../../lib/animation/edit";
import KeyButton from "../layout/KeyButton";
import { useEditor as useEd } from "../../store/editor";

const EMPTY: CharacterState = { morphs: {}, bones: {}, materials: {}, hiddenMeshes: [] };
const DEG = Math.PI / 180;
const field = "bg-bg border border-border rounded px-2 py-1 text-text focus:outline-none focus:border-accent";
const small = "px-2 py-1 rounded bg-panel-2 border border-border hover:border-accent hover:bg-accent/25 text-xs";

type Tab = "check" | "faces" | "pose" | "look" | "save";
const TABS: { id: Tab; label: string }[] = [
  { id: "check", label: "Check" },
  { id: "faces", label: "Faces" },
  { id: "pose", label: "Pose" },
  { id: "look", label: "Look" },
  { id: "save", label: "Save" },
];

interface Ctx {
  obj: SceneObject;
  info: ModelInfo;
  st: CharacterState;
  /** Undoable edit. Same key within a moment = one undo step (slider drags). */
  edit: (fn: (c: CharacterState) => CharacterState, key: string) => void;
}

/* ---------------- tabs ---------------- */

function CheckTab({ info }: Ctx) {
  const items = buildReport(info);
  const color = { ok: "text-green-400", warn: "text-yellow-300", info: "text-accent-2" } as const;
  const icon = { ok: "✓", warn: "!", info: "i" } as const;
  return (
    <ul className="space-y-2">
      {items.map((it, i) => (
        <li key={i} className="rounded border border-border bg-bg/40 p-2">
          <div className={`font-medium ${color[it.level]}`}>
            {icon[it.level]} {it.title}
          </div>
          <div className="mt-0.5 text-muted leading-relaxed break-words">{it.detail}</div>
        </li>
      ))}
    </ul>
  );
}

function FacesTab({ obj, info, st, edit }: Ctx) {
  if (info.morphTargets.length === 0) {
    return <p className="text-muted leading-relaxed">This model has no expression morphs (blendshapes), so there is nothing to slide. See the Check tab.</p>;
  }
  const mouth = new Set(mouthMorphsOf(info));
  return (
    <div className="space-y-2">
      {info.morphTargets.map((name) => {
        const v = st.morphs[name] ?? 0;
        return (
          <div key={name} className="flex items-start gap-1">
          <KeyButton objectId={obj.id} channel={`morph:${name}`} value={[v]} />
          <label className="block flex-1">
            <div className="flex justify-between">
              <span>
                {name} {mouth.has(name) && <span className="text-xs text-accent-2">mouth</span>}
              </span>
              <span className="text-muted tabular-nums">{v.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={v}
              className="w-full accent-accent"
              onChange={(e) =>
                edit((c) => {
                  const morphs = { ...c.morphs };
                  const n = Number(e.target.value);
                  if (n === 0) delete morphs[name];
                  else morphs[name] = n;
                  return { ...c, morphs };
                }, `morph:${name}`)
              }
            />
          </label>
          </div>
        );
      })}
      <button className={small} onClick={() => edit((c) => ({ ...c, morphs: {} }), "morph-reset")}>
        Reset all expressions
      </button>
    </div>
  );
}

function PoseTab({ obj, info, st, edit }: Ctx) {
  const [q, setQ] = useState("");
  const [bone, setBone] = useState<string | null>(null);
  if (info.boneNames.length === 0) return <p className="text-muted leading-relaxed">This model has no skeleton, so there are no bones to pose.</p>;

  const shown = info.boneNames.filter((b) => b.toLowerCase().includes(q.toLowerCase()));
  const rot = (bone && st.bones[bone]) || [0, 0, 0];
  const posed = Object.keys(st.bones).length;
  const setAxis = (axis: 0 | 1 | 2, deg: number) =>
    edit((c) => {
      const r: [number, number, number] = [...((bone && c.bones[bone]) || [0, 0, 0])] as [number, number, number];
      r[axis] = deg * DEG;
      const bones = { ...c.bones };
      if (r.every((x) => x === 0)) delete bones[bone!];
      else bones[bone!] = r;
      return { ...c, bones };
    }, `bone:${bone}:${axis}`);

  return (
    <div className="space-y-2">
      <input className={`${field} w-full`} placeholder={`Search ${info.boneNames.length} bones…`} value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="max-h-44 overflow-y-auto rounded border border-border">
        {shown.map((b) => (
          <li key={b}>
            <button
              onClick={() => setBone(b)}
              className={`w-full text-left px-2 py-1 truncate ${b === bone ? "bg-accent/15 text-accent" : "hover:bg-panel-2"}`}
            >
              {st.bones[b] ? "● " : ""}
              {b}
            </button>
          </li>
        ))}
      </ul>

      {bone ? (
        <div className="space-y-1">
          <div className="font-medium truncate flex items-center">
            <KeyButton objectId={obj.id} channel={`bone:${bone}`} value={rot} />
            {bone}
          </div>
          {(["X", "Y", "Z"] as const).map((a, i) => (
            <label key={a} className="flex items-center gap-2">
              <span className="w-4 text-muted">{a}</span>
              <input
                type="range"
                min={-180}
                max={180}
                step={1}
                value={Math.round(rot[i]! / DEG)}
                className="flex-1 accent-accent"
                onChange={(e) => setAxis(i as 0 | 1 | 2, Number(e.target.value))}
              />
              <span className="w-10 text-right tabular-nums text-muted">{Math.round(rot[i]! / DEG)}°</span>
            </label>
          ))}
          <button className={small} onClick={() => edit((c) => { const bones = { ...c.bones }; delete bones[bone]; return { ...c, bones }; }, `bone-reset:${bone}`)}>
            Reset this bone
          </button>
        </div>
      ) : (
        <p className="text-muted">Pick a bone to rotate it. 0° is the original rest pose.</p>
      )}
      {posed > 0 && (
        <button className={small} onClick={() => edit((c) => ({ ...c, bones: {} }), "bone-reset-all")}>
          Reset whole pose ({posed} bone{posed > 1 ? "s" : ""})
        </button>
      )}
    </div>
  );
}

function LookTab({ info, st, edit }: Ctx) {
  const textures = useAssets((s) => s.textures);
  const fileInput = useRef<HTMLInputElement>(null);
  const hidden = new Set(st.hiddenMeshes);
  const allToon = info.materials.length > 0 && info.materials.every((m) => st.materials[m.key]?.toon);

  const setMat = (key: string, patch: Partial<NonNullable<CharacterState["materials"][string]>>, k: string) =>
    edit((c) => {
      const next = { ...(c.materials[key] ?? {}), ...patch };
      for (const f of Object.keys(next) as (keyof typeof next)[]) if (next[f] === undefined || next[f] === false) delete next[f];
      const materials = { ...c.materials };
      if (Object.keys(next).length === 0) delete materials[key];
      else materials[key] = next;
      return { ...c, materials };
    }, k);

  return (
    <div className="space-y-4">
      <section className="space-y-1">
        <h4 className="border-l-[3px] border-accent pl-2 text-[13px] font-semibold uppercase tracking-wider text-white">Parts (show / hide)</h4>
        <p className="text-muted">Switch off hair, hats or clothes if the model has them as separate parts.</p>
        <ul className="max-h-36 overflow-y-auto rounded border border-border">
          {info.meshNames.map((m) => (
            <li key={m}>
              <label className="flex items-center gap-2 px-2 py-1 hover:bg-panel-2">
                <input
                  type="checkbox"
                  checked={!hidden.has(m)}
                  onChange={(e) =>
                    edit((c) => ({
                      ...c,
                      hiddenMeshes: e.target.checked ? c.hiddenMeshes.filter((x) => x !== m) : [...c.hiddenMeshes, m],
                    }), `mesh:${m}`)
                  }
                />
                <span className="truncate">{m}</span>
              </label>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="border-l-[3px] border-accent pl-2 text-[13px] font-semibold uppercase tracking-wider text-white">Materials</h4>
          <label className="flex items-center gap-1 text-xs">
            <input
              type="checkbox"
              checked={allToon}
              onChange={(e) =>
                edit((c) => {
                  const materials = { ...c.materials };
                  for (const m of info.materials) {
                    const next = { ...(materials[m.key] ?? {}), toon: e.target.checked || undefined };
                    if (!next.toon) delete next.toon;
                    if (Object.keys(next).length) materials[m.key] = next;
                    else delete materials[m.key];
                  }
                  return { ...c, materials };
                }, "toon-all")
              }
            />
            Cartoon shading for all
          </label>
        </div>

        {info.materials.map((m) => {
          const ov = st.materials[m.key] ?? {};
          return (
            <div key={m.key} className="rounded border border-border bg-bg/40 p-2 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium" title={m.key}>{m.key}</span>
                {Object.keys(ov).length > 0 && (
                  <button className="text-xs underline text-muted" onClick={() => edit((c) => { const materials = { ...c.materials }; delete materials[m.key]; return { ...c, materials }; }, `mat-reset:${m.key}`)}>
                    reset
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  disabled={m.color === null}
                  title={m.color === null ? "This material has no base color" : "Color"}
                  className="h-7 w-12 bg-bg border border-border rounded disabled:opacity-30"
                  value={ov.color ?? m.color ?? "#ffffff"}
                  onChange={(e) => setMat(m.key, { color: e.target.value }, `mat-color:${m.key}`)}
                />
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={!!ov.toon} onChange={(e) => setMat(m.key, { toon: e.target.checked }, `mat-toon:${m.key}`)} />
                  Toon
                </label>
              </div>
              <select
                className={`${field} w-full`}
                value={ov.textureAssetId ?? ""}
                onChange={(e) => setMat(m.key, { textureAssetId: e.target.value || undefined }, `mat-tex:${m.key}`)}
              >
                <option value="">{m.textured ? "Original texture" : "No texture"}</option>
                {textures.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
          );
        })}

        <input
          ref={fileInput}
          type="file"
          accept=".png,.jpg,.jpeg,.webp"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) await importTextureIntoProject(f);
          }}
        />
        <button className={small} onClick={() => fileInput.current?.click()}>Import image (PNG / JPG / WebP)…</button>
        <p className="text-muted leading-relaxed">Imported images go to your project's Textures folder, then pick one in a material's list above.</p>
      </section>
    </div>
  );
}

function SaveTab({ obj }: Ctx) {
  const [name, setName] = useState(obj.name);
  return (
    <div className="space-y-2">
      <p className="text-muted leading-relaxed">
        Save this character (model, textures, expressions, pose, looks) to your workspace's Character
        Library. Any project in this workspace can add it again from the left panel.
      </p>
      <input className={`${field} w-full`} value={name} onChange={(e) => setName(e.target.value)} />
      <button className="w-full py-1.5 rounded bg-accent text-black font-medium hover:brightness-110" onClick={() => void saveToLibrary(obj.id, name)}>
        Save to Character Library
      </button>
    </div>
  );
}

/* ---------------- panel ---------------- */

export default function CharacterPanel() {
  const objects = useObjects();
  const selectedId = useEditor((s) => s.selectedId);
  const models = useAssets((s) => s.models);
  const updateObject = useProject((s) => s.updateObject);
  const [tab, setTab] = useState<Tab>("check");

  const obj = objects.find((o) => o.id === selectedId && o.kind === "model") ?? null;
  const pose = usePose(obj?.id);
  const info = obj ? models.find((m) => m.id === obj.assetId) : undefined;

  if (!obj || !info) {
    return (
      <aside className="h-full overflow-y-auto bg-panel p-3 space-y-2" aria-label="Character">
        <h3 className="border-l-[3px] border-accent pl-2 text-[13px] font-semibold uppercase tracking-wider text-white">Character studio</h3>
        <p className="text-muted leading-relaxed">
          Select an imported model in the viewport or the hierarchy to check it, change its
          expression, pose, colors and parts. To start, import a rigged .glb or add a saved
          character from the Character Library on the left.
        </p>
      </aside>
    );
  }

  const base = obj.character ?? EMPTY;
  // What the character looks like at the playhead (animated morphs/bones layered over the static ones).
  const st: CharacterState = { ...base, morphs: { ...base.morphs, ...pose?.morphs }, bones: { ...base.bones, ...pose?.bones } };
  const auto = useEd.getState().autoKey;
  const ctx: Ctx = {
    obj,
    info,
    st,
    edit: (fn, key) => {
      // Expression / bone edits on animated channels (or with Auto-key on) become keyframes at the playhead;
      // everything else edits the static character as before.
      const next = fn(st);
      const keep = { ...base, ...fn(base) };
      const morphs = { ...keep.morphs };
      const bones = { ...keep.bones };
      for (const n of new Set([...Object.keys(st.morphs), ...Object.keys(next.morphs)])) {
        const a = st.morphs[n] ?? 0;
        const b = next.morphs[n] ?? 0;
        if (a !== b && keyIfAnimated(obj.id, `morph:${n}`, [b], { key: `${obj.id}:${key}` })) {
          if (base.morphs[n] === undefined) delete morphs[n];
          else morphs[n] = base.morphs[n]!;
        } else if (isAnimated(obj.id, `morph:${n}`)) {
          if (base.morphs[n] === undefined) delete morphs[n];
          else morphs[n] = base.morphs[n]!;
        }
      }
      for (const n of new Set([...Object.keys(st.bones), ...Object.keys(next.bones)])) {
        const a = st.bones[n] ?? [0, 0, 0];
        const b = next.bones[n] ?? [0, 0, 0];
        const changed = a.some((x, i) => x !== b[i]);
        if ((changed && keyIfAnimated(obj.id, `bone:${n}`, b, { key: `${obj.id}:${key}` })) || isAnimated(obj.id, `bone:${n}`)) {
          if (base.bones[n] === undefined) delete bones[n];
          else bones[n] = base.bones[n]!;
        }
      }
      updateObject(obj.id, { character: { ...keep, morphs, bones } }, `${obj.id}:${key}`);
    },
  };
  void auto; void baseValueOf;

  return (
    <aside className="h-full flex flex-col bg-panel" aria-label="Character">
      <div className="px-3 pt-2 pb-1">
        <h3 className="border-l-[3px] border-accent pl-2 text-[13px] font-semibold uppercase tracking-wider text-white">Character</h3>
        <div className="font-medium truncate">{obj.name}</div>
      </div>
      <div className="flex border-b border-border px-2" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-2 text-[13px] font-semibold border-b-[3px] ${tab === t.id ? "border-accent text-accent bg-panel-2/60" : "border-transparent text-white hover:bg-panel-2/60"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        {tab === "check" && <CheckTab {...ctx} />}
        {tab === "faces" && <FacesTab {...ctx} />}
        {tab === "pose" && <PoseTab {...ctx} />}
        {tab === "look" && <LookTab {...ctx} />}
        {tab === "save" && <SaveTab {...ctx} />}
      </div>
    </aside>
  );
}
