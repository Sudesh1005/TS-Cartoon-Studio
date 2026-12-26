import { useMemo, useState } from "react";
import type { CharacterState, Lipsync, SceneObject } from "@cartoon/schema";
import { formatTimecode } from "../../lib/format";
import { addVisemeKey, generateFromAudio, sourceClips } from "../../lib/lipsync/edit";
import { VISEMES, VISEME_CHANNEL, detectRig, findHeadBone, findJawBone } from "../../lib/lipsync/visemes";
import type { ModelInfo } from "../../lib/models";
import { useAssets } from "../../store/assets";
import { useEditor } from "../../store/editor";
import { usePlayback } from "../../store/playback";
import { useActiveScene, useObjects, useProject } from "../../store/project";

const field = "bg-bg border border-border rounded px-2 py-1 text-text focus:outline-none focus:border-accent";
const btn = "px-2 py-1 rounded bg-panel-2 border border-border hover:border-accent hover:bg-accent/25 text-xs disabled:opacity-40";
const EMPTY: CharacterState = { morphs: {}, bones: {}, materials: {}, hiddenMeshes: [] };
const BLANK: Lipsync = { mode: "none", morphs: {} };

/** Number keys 1-7 and 0 map to mouth shapes (also wired in StudioLayout). */
export const VISEME_HOTKEYS: Record<string, number> = { "1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "0": 0 };
const HOTKEY_OF = Object.fromEntries(Object.entries(VISEME_HOTKEYS).map(([k, v]) => [v, k]));

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border px-3 py-2">
      <h3 className="py-1 border-l-[3px] border-accent pl-2 text-[13px] font-semibold uppercase tracking-wider text-white">{title}</h3>
      {children}
    </section>
  );
}

/* ---------------- rig ---------------- */

function RigSection({ obj, info }: { obj: SceneObject; info: ModelInfo }) {
  const update = useProject((s) => s.updateObject);
  const ls = obj.character?.lipsync ?? BLANK;
  const set = (next: Lipsync, key: string) =>
    update(obj.id, { character: { ...(obj.character ?? EMPTY), lipsync: next } }, `${obj.id}:lip:${key}`);
  const det = useMemo(() => detectRig(info.morphTargets, info.boneNames), [info]);

  return (
    <Section title="Mouth rig">
      <div className="space-y-2">
        <label className="flex items-center gap-2">
          <span className="w-16 text-muted">Method</span>
          <select aria-label="Lip-sync method" className={`${field} flex-1`} value={ls.mode} onChange={(e) => {
            const mode = e.target.value as Lipsync["mode"];
            // Switching method keeps what you set before, and fills in a sensible start for the new one.
            const d = det.mode === mode ? det : undefined;
            const head = findHeadBone(info.boneNames) ?? info.boneNames[0];
            const jawBone = findJawBone(info.boneNames) ?? head;
            set({
              ...ls,
              mode,
              jaw: ls.jaw ?? d?.jaw ?? (jawBone ? { bone: jawBone, axis: "x", angle: 0.35 } : undefined),
              sprite: ls.sprite ?? d?.sprite ?? (head ? { bone: head, offset: [0, 0, 0.1], size: 0.2, color: "#3b0d12" } : undefined),
              morphs: Object.keys(ls.morphs).length ? ls.morphs : d?.morphs ?? {},
            }, "mode");
          }}>
            <option value="none">Off</option>
            <option value="morph">Blendshapes (morph targets)</option>
            <option value="jaw">Jaw bone</option>
            <option value="sprite">Drawn mouth (any model)</option>
          </select>
        </label>
        <div className="flex items-center gap-2">
          <button className={btn} onClick={() => set(det, "auto")}>Auto-detect</button>
          <span className="text-muted">
            {det.mode === "morph" && "Found mouth blendshapes."}
            {det.mode === "jaw" && "No mouth blendshapes, found a jaw bone."}
            {det.mode === "sprite" && "No mouth blendshapes or jaw bone: use the drawn mouth."}
            {det.mode === "none" && "Nothing to drive on this model."}
          </span>
        </div>

        {ls.mode === "morph" && (
          <div className="space-y-1">
            {info.morphTargets.length === 0 && <p className="text-yellow-300">This model has no morph targets. Pick the jaw bone or drawn mouth.</p>}
            {VISEMES.filter((v) => v.id > 0).map((v) => {
              const list = ls.morphs[v.key] ?? [];
              const first = list[0];
              return (
                <div key={v.key} className="flex items-center gap-1">
                  <span className="w-8 text-accent-2 font-medium">{v.letter}</span>
                  <select
                    aria-label={`Morph for ${v.key}`}
                    className={`${field} flex-1 min-w-0`}
                    value={first?.morph ?? ""}
                    onChange={(e) => {
                      const m = e.target.value;
                      const rest = list.slice(1);
                      set({ ...ls, morphs: { ...ls.morphs, [v.key]: m ? [{ morph: m, weight: first?.weight ?? 1 }, ...rest] : rest } }, `m:${v.key}`);
                    }}
                  >
                    <option value="">(none)</option>
                    {info.morphTargets.map((m) => <option key={m}>{m}</option>)}
                  </select>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    aria-label={`Weight for ${v.key}`}
                    value={first?.weight ?? 1}
                    disabled={!first}
                    className="w-16 accent-accent"
                    onChange={(e) => first && set({ ...ls, morphs: { ...ls.morphs, [v.key]: [{ ...first, weight: Number(e.target.value) }, ...list.slice(1)] } }, `w:${v.key}`)}
                  />
                  {list.length > 1 && <span className="text-muted" title="More blendshapes are mixed in by Auto-detect">+{list.length - 1}</span>}
                </div>
              );
            })}
          </div>
        )}

        {ls.mode === "jaw" && (
          <div className="space-y-1">
            <label className="flex items-center gap-2"><span className="w-16 text-muted">Bone</span>
              <select aria-label="Jaw bone" className={`${field} flex-1 min-w-0`} value={ls.jaw?.bone ?? ""} onChange={(e) => set({ ...ls, jaw: { axis: "x", angle: 0.35, ...ls.jaw, bone: e.target.value } }, "jawbone")}>
                {info.boneNames.map((b) => <option key={b}>{b}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2"><span className="w-16 text-muted">Axis</span>
              <select aria-label="Jaw axis" className={field} value={ls.jaw?.axis ?? "x"} onChange={(e) => ls.jaw && set({ ...ls, jaw: { ...ls.jaw, axis: e.target.value as "x" | "y" | "z" } }, "jawaxis")}>
                <option>x</option><option>y</option><option>z</option>
              </select>
              <span className="text-muted">If the jaw turns the wrong way, change the axis or use a negative angle.</span>
            </label>
            <label className="flex items-center gap-2"><span className="w-16 text-muted">Open by</span>
              <input type="range" aria-label="Jaw angle" min={-60} max={60} step={1} className="flex-1 accent-accent" value={Math.round(((ls.jaw?.angle ?? 0.35) * 180) / Math.PI)} onChange={(e) => ls.jaw && set({ ...ls, jaw: { ...ls.jaw, angle: (Number(e.target.value) * Math.PI) / 180 } }, "jawangle")} />
              <span className="w-10 text-right tabular-nums">{Math.round(((ls.jaw?.angle ?? 0.35) * 180) / Math.PI)}°</span>
            </label>
          </div>
        )}

        {ls.mode === "sprite" && ls.sprite && (
          <div className="space-y-1">
            <label className="flex items-center gap-2"><span className="w-16 text-muted">On bone</span>
              <select aria-label="Mouth bone" className={`${field} flex-1 min-w-0`} value={ls.sprite.bone} onChange={(e) => set({ ...ls, sprite: { ...ls.sprite!, bone: e.target.value } }, "spbone")}>
                {info.boneNames.map((b) => <option key={b}>{b}</option>)}
              </select>
            </label>
            {(["x", "y", "z"] as const).map((a, i) => (
              <label key={a} className="flex items-center gap-2"><span className="w-16 text-muted">Offset {a}</span>
                <input type="range" aria-label={`Mouth offset ${a}`} min={-1} max={1} step={0.01} className="flex-1 accent-accent" value={ls.sprite!.offset[i]!} onChange={(e) => { const o: [number, number, number] = [...ls.sprite!.offset]; o[i] = Number(e.target.value); set({ ...ls, sprite: { ...ls.sprite!, offset: o } }, `spo${i}`); }} />
                <span className="w-10 text-right tabular-nums">{ls.sprite!.offset[i]!.toFixed(2)}</span>
              </label>
            ))}
            <label className="flex items-center gap-2"><span className="w-16 text-muted">Size</span>
              <input type="range" aria-label="Mouth size" min={0.02} max={1} step={0.01} className="flex-1 accent-accent" value={ls.sprite.size} onChange={(e) => set({ ...ls, sprite: { ...ls.sprite!, size: Number(e.target.value) } }, "spsize")} />
              <span className="w-10 text-right tabular-nums">{ls.sprite.size.toFixed(2)}</span>
            </label>
            <label className="flex items-center gap-2"><span className="w-16 text-muted">Color</span>
              <input type="color" aria-label="Mouth color" value={ls.sprite.color} onChange={(e) => set({ ...ls, sprite: { ...ls.sprite!, color: e.target.value } }, "spcolor")} />
            </label>
            <p className="text-muted leading-relaxed">Offsets are in the bone's own space: nudge until the mouth sits on the face. Select the Head bone for most characters.</p>
          </div>
        )}
      </div>
    </Section>
  );
}

/* ---------------- shapes (palette) ---------------- */

function PaletteSection({ obj }: { obj: SceneObject }) {
  const [keyOnClick, setKeyOnClick] = useState(true);
  const preview = useEditor((s) => s.previewViseme);
  const setPreview = useEditor((s) => s.setPreviewViseme);
  const playing = usePlayback((s) => s.playing);
  return (
    <Section title="Mouth shapes">
      <div className="grid grid-cols-2 gap-1">
        {VISEMES.map((v) => (
          <button
            key={v.id}
            aria-label={`Mouth ${v.key}`}
            className={`${btn} text-left ${preview?.viseme === v.id && preview.objectId === obj.id ? "ring-1 ring-accent" : ""}`}
            title={v.label}
            onClick={() => (keyOnClick ? addVisemeKey(obj.id, v.id) : setPreview(preview?.viseme === v.id ? null : { objectId: obj.id, viseme: v.id }))}
          >
            <span className="inline-block w-5 text-accent-2 font-bold">{HOTKEY_OF[v.id]}</span>
            {v.label}
            <span className="block pl-5 text-muted">{v.hint}</span>
          </button>
        ))}
      </div>
      <label className="mt-2 flex items-center gap-2 text-muted">
        <input type="checkbox" checked={keyOnClick} onChange={(e) => { setKeyOnClick(e.target.checked); setPreview(null); }} />
        Click adds a keyframe at the playhead (off = just preview the shape)
      </label>
      <p className="mt-1 text-muted leading-relaxed">
        Live tapping: press Space to play the voice, then hit the number keys {playing && <b className="text-accent">(playing)</b>} in time with the speech. Each tap is a keyframe you can drag later.
      </p>
    </Section>
  );
}

/* ---------------- auto + tools ---------------- */

function ToolsSection({ obj }: { obj: SceneObject }) {
  const scene = useActiveScene();
  const selectedAudio = useEditor((s) => s.selectedAudio);
  const selectedKey = useEditor((s) => s.selectedKey);
  const selectKey = useEditor((s) => s.selectKey);
  const [sens, setSens] = useState(0.5);
  const [msg, setMsg] = useState("");
  const [shift, setShift] = useState(0.1);
  const store = useProject.getState;
  const fps = useProject((s) => s.project?.settings.fps ?? 30);
  const track = scene?.tracks.find((t) => t.object === obj.id && t.channel === VISEME_CHANNEL);
  const key = track && selectedKey?.trackId === track.id ? track.keys.find((k) => Math.abs(k.t - selectedKey.t) < 1e-6) : undefined;
  const nClips = scene ? sourceClips().length : 0;

  return (
    <>
      <Section title="From the voice">
        <p className="text-muted leading-relaxed mb-2">
          Makes starter mouth keys from loudness: open when the voice is loud, closed in the pauses. It does not recognise words (no AI), so fix shapes by hand afterwards.
        </p>
        <label className="flex items-center gap-2 text-muted">
          Sensitivity
          <input type="range" aria-label="Sensitivity" min={0} max={1} step={0.05} value={sens} className="flex-1 accent-accent" onChange={(e) => setSens(Number(e.target.value))} />
        </label>
        <div className="mt-2 flex items-center gap-2">
          <button className={btn} onClick={() => setMsg(`${generateFromAudio(obj.id, sens)} keys written.`)}>
            Generate from {selectedAudio.length ? "selected clip" : "voice track"}
          </button>
          <span className="text-muted">{nClips} clip{nClips === 1 ? "" : "s"} · replaces keys in that range</span>
        </div>
        {msg && <p className="mt-1 text-accent-2">{msg}</p>}
      </Section>

      <Section title="Mouth keys">
        {!track ? (
          <p className="text-muted">No mouth keys yet. Tap a shape above or generate from the voice.</p>
        ) : (
          <div className="space-y-2">
            <div className="text-muted">{track.keys.length} keys · {formatTimecode(track.keys[0]?.t ?? 0, fps)} to {formatTimecode(track.keys[track.keys.length - 1]?.t ?? 0, fps)}</div>
            {key ? (
              <div className="rounded border border-border p-2 space-y-1">
                <div className="text-muted">Key at {formatTimecode(key.t, fps)}</div>
                <label className="flex items-center gap-2"><span className="w-14 text-muted">Shape</span>
                  <select aria-label="Key viseme" className={`${field} flex-1`} value={Math.round(key.v[0] ?? 0)} onChange={(e) => store().setKey(obj.id, VISEME_CHANNEL, key.t, [Number(e.target.value), key.v[1] ?? 1], { ease: "hold" })}>
                    {VISEMES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-2"><span className="w-14 text-muted">Amount</span>
                  <input type="range" aria-label="Key amount" min={0.1} max={1} step={0.05} className="flex-1 accent-accent" value={key.v[1] ?? 1} onChange={(e) => store().setKey(obj.id, VISEME_CHANNEL, key.t, [key.v[0] ?? 0, Number(e.target.value)], { ease: "hold", key: `${track.id}:amt` })} />
                  <span className="w-10 text-right tabular-nums">{Math.round((key.v[1] ?? 1) * 100)}%</span>
                </label>
                <button className={btn} onClick={() => { const i = track.keys.indexOf(key); store().deleteKey(track.id, i); selectKey(null); }}>Delete key</button>
              </div>
            ) : (
              <p className="text-muted">Click a mouth key on the timeline to edit it. Drag it to change its timing.</p>
            )}
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-muted">Shift all by</span>
              <input type="number" aria-label="Shift seconds" step={0.05} className={`${field} w-16`} value={shift} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && setShift(e.target.valueAsNumber)} />
              <span className="text-muted">s</span>
              <button className={btn} onClick={() => store().shiftTrack(track.id, -Math.abs(shift))}>← earlier</button>
              <button className={btn} onClick={() => store().shiftTrack(track.id, Math.abs(shift))}>later →</button>
            </div>
            <button className={btn} onClick={() => { store().deleteTrack(track.id); selectKey(null); }}>Clear all mouth keys</button>
          </div>
        )}
      </Section>
    </>
  );
}

export default function LipSyncPanel() {
  const objects = useObjects();
  const selectedId = useEditor((s) => s.selectedId);
  const models = useAssets((s) => s.models);
  const obj = objects.find((o) => o.id === selectedId && o.kind === "model") ?? null;
  const info = obj ? models.find((m) => m.id === obj.assetId) : undefined;

  if (!obj || !info) {
    return (
      <aside className="h-full overflow-y-auto bg-panel p-3 space-y-2" aria-label="Lip sync">
        <h3 className="border-l-[3px] border-accent pl-2 text-[13px] font-semibold uppercase tracking-wider text-white">Lip sync</h3>
        <p className="text-muted leading-relaxed">
          Select a character (an imported model) in the viewport or the hierarchy. Then pick how its mouth moves, and key the mouth shapes against your voice-over.
        </p>
      </aside>
    );
  }
  return (
    <aside className="h-full overflow-y-auto bg-panel" aria-label="Lip sync">
      <div className="px-3 pt-2 pb-1">
        <h3 className="border-l-[3px] border-accent pl-2 text-[13px] font-semibold uppercase tracking-wider text-white">Lip sync</h3>
        <div className="font-medium truncate">{obj.name}</div>
      </div>
      <RigSection obj={obj} info={info} />
      <PaletteSection obj={obj} />
      <ToolsSection obj={obj} />
    </aside>
  );
}
