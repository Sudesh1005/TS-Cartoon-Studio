import { useRef, useState } from "react";
import type { Environment, Lighting, Scene } from "@cartoon/schema";
import { useAssets } from "../../store/assets";
import { useEditor } from "../../store/editor";
import { useObjects, useProject } from "../../store/project";
import { PRESETS, presetById, type PresetId } from "../../lib/presets";
import { importTextureIntoProject } from "../../lib/projectIO";
import { saveSceneToLibrary } from "../../lib/sceneLibrary";
import { applyLookPreset, type LookPresetId } from "../../lib/lookPresets";

export const field = "bg-bg border border-border rounded px-2 py-1 text-text focus:outline-none focus:border-accent";
export const btn = "px-2 py-1 rounded bg-panel-2 border border-border hover:border-accent hover:bg-accent/25 text-xs disabled:opacity-40";

export function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border px-3 py-2">
      <h3 className="py-1 border-l-[3px] border-accent pl-2 text-[13px] font-semibold uppercase tracking-wider text-white">{title}</h3>
      <div className="space-y-1.5">{children}</div>
    </section>
  );
}

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-muted">{label}</span>
      {children}
    </label>
  );
}

export function Slider({ label, value, min, max, step, unit = "", onChange }: { label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <Row label={label}>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="flex-1 min-w-0 accent-accent" />
      <span className="w-12 text-right tabular-nums text-muted">{Math.round(value * 100) / 100}{unit}</span>
    </Row>
  );
}

export function Color({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Row label={label}>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-7 w-14 bg-bg border border-border rounded" />
    </Row>
  );
}

export default function ScenePanel({ scene }: { scene: Scene }) {
  const updateScene = useProject((s) => s.updateScene);
  const addObjects = useProject((s) => s.addObjects);
  const clearObjects = useProject((s) => s.clearObjects);
  const removeScene = useProject((s) => s.removeScene);
  const duplicateScene = useProject((s) => s.duplicateScene);
  const objectCount = useObjects().length;
  const textures = useAssets((s) => s.textures);
  const sendCameraCmd = useEditor((s) => s.sendCameraCmd);
  const [preset, setPreset] = useState<PresetId>("village");
  const [libName, setLibName] = useState(scene.name);
  const imgInput = useRef<HTMLInputElement>(null);

  const { environment: env, lighting: light, look } = scene;
  const setEnv = (patch: Partial<Environment>) => updateScene(scene.id, { environment: { ...env, ...patch } });
  const setLight = (patch: Partial<Lighting>) => updateScene(scene.id, { lighting: { ...light, ...patch } });
  const setOutline = (patch: Partial<typeof look.outline>) => updateScene(scene.id, { look: { ...look, outline: { ...look.outline, ...patch } } });
  const setLook = (patch: Partial<typeof look>) => updateScene(scene.id, { look: { ...look, ...patch } });
  const setGrade = (patch: Partial<typeof look.grade>) => updateScene(scene.id, { look: { ...look, grade: { ...look.grade, ...patch } } });
  const applyPreset = (id: LookPresetId) => updateScene(scene.id, applyLookPreset(look, light, id));
  const bg = env.background;

  return (
    <div>
      <Group title="Scene">
        <Row label="Name">
          <input className={`${field} w-full`} value={scene.name} onChange={(e) => updateScene(scene.id, { name: e.target.value })} />
        </Row>
        <Row label="Duration (s)">
          <input
            className={`${field} w-full`}
            type="number"
            min={1}
            max={600}
            value={scene.duration}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 1 && v <= 600) updateScene(scene.id, { duration: v });
            }}
          />
        </Row>
        <div className="flex gap-2 pt-1">
          <button className={btn} onClick={() => duplicateScene(scene.id)}>Duplicate scene</button>
          <button
            className={`${btn} hover:!bg-red-500/30 text-red-300`}
            onClick={() => {
              if (!removeScene(scene.id)) useAssets.getState().setError("A project needs at least one scene.");
            }}
          >
            Delete scene
          </button>
        </div>
      </Group>

      <Group title="Quick environment">
        <Row label="Preset">
          <select className={`${field} w-full`} value={preset} onChange={(e) => setPreset(e.target.value as PresetId)}>
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </Row>
        <div className="flex flex-wrap gap-2">
          <button className={btn} title="Change sky, ground, fog and light only" onClick={() => { const p = presetById(preset); updateScene(scene.id, { environment: p.environment, lighting: p.lighting }); }}>
            Apply look
          </button>
          <button className={btn} title="Look + place houses, trees, roads... (one undo step)" onClick={() => { const p = presetById(preset); updateScene(scene.id, { environment: p.environment, lighting: p.lighting }); addObjects(p.build()); }}>
            Build layout
          </button>
          <button className={btn} disabled={objectCount === 0} onClick={clearObjects} title="Remove every object in this scene (undoable)">
            Clear objects ({objectCount})
          </button>
        </div>
      </Group>

      <Group title="Background">
        <Row label="Type">
          <select className={`${field} w-full`} value={bg.type} onChange={(e) => setEnv({ background: { ...bg, type: e.target.value as typeof bg.type } })}>
            <option value="sky">Sky gradient</option>
            <option value="color">Solid color</option>
            <option value="image">Picture</option>
          </select>
        </Row>
        {bg.type === "sky" && (
          <>
            <Color label="Top" value={bg.skyTop} onChange={(v) => setEnv({ background: { ...bg, skyTop: v } })} />
            <Color label="Bottom" value={bg.skyBottom} onChange={(v) => setEnv({ background: { ...bg, skyBottom: v } })} />
          </>
        )}
        {bg.type === "color" && <Color label="Color" value={bg.color} onChange={(v) => setEnv({ background: { ...bg, color: v } })} />}
        {bg.type === "image" && (
          <>
            <Row label="Picture">
              <select className={`${field} w-full`} value={bg.imageAssetId ?? ""} onChange={(e) => setEnv({ background: { ...bg, imageAssetId: e.target.value || undefined } })}>
                <option value="">Choose…</option>
                {textures.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </Row>
            <input
              ref={imgInput}
              type="file"
              accept=".png,.jpg,.jpeg,.webp"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                const id = await importTextureIntoProject(f);
                if (id) setEnv({ background: { ...bg, imageAssetId: id } });
              }}
            />
            <button className={btn} onClick={() => imgInput.current?.click()}>Import picture…</button>
            <p className="text-muted leading-relaxed">A 2:1 picture wraps around the scene as a 360° panorama. Any other picture is a flat backdrop.</p>
          </>
        )}
      </Group>

      <Group title="Ground & fog">
        <Row label="Ground">
          <input type="checkbox" checked={env.ground.visible} onChange={(e) => setEnv({ ground: { ...env.ground, visible: e.target.checked } })} />
        </Row>
        {env.ground.visible && (
          <>
            <Color label="Ground color" value={env.ground.color} onChange={(v) => setEnv({ ground: { ...env.ground, color: v } })} />
            <Slider label="Ground size" value={env.ground.size} min={10} max={200} step={5} unit=" m" onChange={(v) => setEnv({ ground: { ...env.ground, size: v } })} />
          </>
        )}
        <Row label="Fog">
          <input type="checkbox" checked={env.fog.enabled} onChange={(e) => setEnv({ fog: { ...env.fog, enabled: e.target.checked } })} />
        </Row>
        {env.fog.enabled && (
          <>
            <Color label="Fog color" value={env.fog.color} onChange={(v) => setEnv({ fog: { ...env.fog, color: v } })} />
            <Slider label="Starts at" value={env.fog.near} min={0} max={100} step={1} unit=" m" onChange={(v) => setEnv({ fog: { ...env.fog, near: Math.min(v, env.fog.far - 1) } })} />
            <Slider label="Full at" value={env.fog.far} min={5} max={250} step={1} unit=" m" onChange={(v) => setEnv({ fog: { ...env.fog, far: Math.max(v, env.fog.near + 1) } })} />
          </>
        )}
      </Group>

      <Group title="Lighting">
        <Slider label="Ambient" value={light.ambient} min={0} max={3} step={0.05} onChange={(v) => setLight({ ambient: v })} />
        <Slider label="Sun" value={light.sunIntensity} min={0} max={5} step={0.05} onChange={(v) => setLight({ sunIntensity: v })} />
        <Color label="Sun color" value={light.sunColor} onChange={(v) => setLight({ sunColor: v })} />
        <Slider label="Sun direction" value={light.sunAzimuth} min={0} max={360} step={1} unit="°" onChange={(v) => setLight({ sunAzimuth: v })} />
        <Slider label="Sun height" value={light.sunElevation} min={5} max={90} step={1} unit="°" onChange={(v) => setLight({ sunElevation: v })} />
        <Row label="Shadows">
          <input type="checkbox" checked={light.shadows} onChange={(e) => setLight({ shadows: e.target.checked })} />
        </Row>
      </Group>

      <Group title="Look">
        <Row label="Style">
          <select aria-label="Look style" value={look.style} onChange={(e) => setLook({ style: e.target.value as "cartoon" | "realistic" })} className={`${field} flex-1`}>
            <option value="cartoon">Cartoon (toon shading)</option>
            <option value="realistic">Realistic (PBR + sky light)</option>
          </select>
        </Row>
        <div className="flex gap-2">
          <button className={btn} onClick={() => applyPreset("cartoon")} title="Toon shading, ink line, no grading">Cartoon preset</button>
          <button className={btn} onClick={() => applyPreset("realistic")} title="Also sets a low warm sun, soft sky light, filmic tone mapping, no ink line">Realistic preset</button>
        </div>
        {look.style === "realistic" && <Slider label="Sky light" value={look.reflections} min={0} max={3} step={0.05} onChange={(v) => setLook({ reflections: v })} />}
        <Slider label="Exposure" value={look.grade.exposure} min={0.3} max={3} step={0.05} onChange={(v) => setGrade({ exposure: v })} />
        <Slider label="Contrast" value={look.grade.contrast} min={0.5} max={1.8} step={0.01} onChange={(v) => setGrade({ contrast: v })} />
        <Slider label="Saturation" value={look.grade.saturation} min={0} max={2} step={0.01} onChange={(v) => setGrade({ saturation: v })} />
        <Slider label="Vignette" value={look.grade.vignette} min={0} max={1} step={0.01} onChange={(v) => setGrade({ vignette: v })} />
        <p className="text-muted text-xs">Realistic works best with realistic models. The built-in props are simple shapes; imported GLB models keep their own textures. Presets change the lighting too, and scene settings are not part of Ctrl+Z.</p>
        <Row label="Ink outline">
          <input type="checkbox" checked={look.outline.enabled} onChange={(e) => setOutline({ enabled: e.target.checked })} />
        </Row>
        {look.outline.enabled && (
          <>
            <Color label="Line color" value={look.outline.color} onChange={(v) => setOutline({ color: v })} />
            <Slider label="Line width" value={look.outline.thickness} min={0.2} max={4} step={0.1} unit="×" onChange={(v) => setOutline({ thickness: v })} />
          </>
        )}
      </Group>

      <Group title="Scene camera">
        <p className="text-muted leading-relaxed">
          {scene.camera ? "This scene has a saved camera. It is used for rendering." : "No saved camera yet. Orbit the viewport, then save the view."}
        </p>
        <div className="flex flex-wrap gap-2">
          <button className={btn} onClick={() => sendCameraCmd("save")}>Save current view</button>
          <button className={btn} disabled={!scene.camera} onClick={() => sendCameraCmd("go")}>Go to scene camera</button>
          <button className={btn} title="Keyframe the current view at the playhead" onClick={() => sendCameraCmd("key")}>◆ Key camera</button>
          <button className={btn} disabled={!scene.camera} onClick={() => updateScene(scene.id, { camera: undefined })}>Forget</button>
        </div>
        {scene.camera && (
          <Slider label="Field of view" value={scene.camera.fov} min={15} max={100} step={1} unit="°" onChange={(v) => updateScene(scene.id, { camera: { ...scene.camera!, fov: v } })} />
        )}
      </Group>

      <Group title="Scene library">
        <p className="text-muted leading-relaxed">Save this scene (objects, sky, lighting, camera and the models it uses) to reuse it in any project in this workspace.</p>
        <input className={`${field} w-full`} value={libName} onChange={(e) => setLibName(e.target.value)} />
        <button className={btn} onClick={() => void saveSceneToLibrary(scene.id, libName)}>Save to Scene Library</button>
      </Group>
    </div>
  );
}
