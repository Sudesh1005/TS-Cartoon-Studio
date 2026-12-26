import { VISEME_NAMES, type Command } from "@cartoon/schema/commands";
import { describeCommand, isDestructive, validateCommands } from "./validate";
import type { CharacterState, Scene, SceneObject } from "@cartoon/schema";
import { useProject } from "../../store/project";
import { useAssets } from "../../store/assets";
import { useEditor } from "../../store/editor";
import { PROP_LABEL, makeProp, presetById } from "../presets";
import { applyLookPreset } from "../lookPresets";
import { VISEMES, VISEME_CHANNEL, autoMapMorphs, detectRig, findHeadBone, findJawBone } from "../lipsync/visemes";
import { addTrack, clampClip, ensureTrack, placeAsset, sceneToFitAudio } from "../audio/edit";
import { generateFromAudio } from "../lipsync/edit";

/** Result of one command, in the order sent. */
export interface CommandResult {
  index: number;
  type: string;
  ok: boolean;
  message: string;
}

export interface RunReport {
  ok: boolean;
  /** Everything was validated and applied as one undo step. */
  applied: boolean;
  results: CommandResult[];
  error?: string;
}

const MAX_OBJECTS_PER_SCENE = 600;
const deg = (d: number) => (d * Math.PI) / 180;
const DEFAULT_CHARACTER: CharacterState = { morphs: {}, bones: {}, materials: {}, hiddenMeshes: [] };
const GROUND_Y: Record<string, number> = { box: 0.5, sphere: 0.5, cylinder: 0.5, cone: 0.5, plane: 0 };

/* ----------------------------- helpers ----------------------------- */

const proj = () => useProject.getState();
function activeScene(): Scene {
  const { project, activeSceneId } = proj();
  const s = project?.scenes.find((x) => x.id === activeSceneId);
  if (!s) throw new Error("No project is open.");
  return s;
}
export function findObject(ref: string): SceneObject {
  const s = activeScene();
  const byId = s.objects.find((o) => o.id === ref);
  if (byId) return byId;
  const lower = ref.toLowerCase();
  const exact = s.objects.filter((o) => o.name === ref);
  if (exact.length === 1) return exact[0]!;
  const ci = s.objects.filter((o) => o.name.toLowerCase() === lower);
  if (ci.length === 1) return ci[0]!;
  if (exact.length + ci.length > 1) throw new Error(`Several objects are named "${ref}". Rename one first.`);
  const names = s.objects.map((o) => o.name).slice(0, 15).join(", ");
  throw new Error(`No object named "${ref}" in scene "${s.name}". Objects: ${names || "(none)"}.`);
}
const baseName = (p: string) => p.split("/").pop() ?? p;
const stripExt = (n: string) => n.replace(/\.[a-z0-9]{2,5}$/i, "");
function findAudio(name: string) {
  const list = (proj().project?.assets ?? []).filter((a) => a.kind === "audio");
  const l = name.toLowerCase();
  const hit = list.find((a) => a.id === name) ?? list.find((a) => baseName(a.path).toLowerCase() === l) ?? list.find((a) => stripExt(baseName(a.path)).toLowerCase() === stripExt(l));
  if (!hit) throw new Error(`No imported audio "${name}". Available: ${list.map((a) => baseName(a.path)).join(", ") || "(none, use the import_files tool first)"}.`);
  return hit;
}
function findTexture(name: string) {
  const list = useAssets.getState().textures;
  const l = name.toLowerCase();
  const hit = list.find((t) => t.id === name) ?? list.find((t) => t.name.toLowerCase() === l) ?? list.find((t) => stripExt(t.name).toLowerCase() === stripExt(l));
  if (!hit) throw new Error(`No imported image "${name}". Available: ${list.map((t) => t.name).join(", ") || "(none, use the import_files tool first)"}.`);
  return hit;
}
function findSceneRef(ref?: string): Scene {
  if (!ref) return activeScene();
  const scenes = proj().project?.scenes ?? [];
  const l = ref.toLowerCase();
  const s = scenes.find((x) => x.id === ref) ?? scenes.find((x) => x.name.toLowerCase() === l);
  if (!s) throw new Error(`No scene "${ref}". Scenes: ${scenes.map((x) => x.name).join(", ")}.`);
  return s;
}
function pick(keys: readonly string[], want: string, what: string): string {
  const l = want.toLowerCase();
  const hit = keys.find((k) => k === want) ?? keys.find((k) => k.toLowerCase() === l);
  if (!hit) throw new Error(`No ${what} "${want}". Available: ${keys.slice(0, 40).join(", ") || "none"}${keys.length > 40 ? ", ..." : ""}.`);
  return hit;
}
function findAudioClips(assetId: string, at?: number) {
  const clips = activeScene().audioClips.filter((k) => k.asset === assetId && (at === undefined || Math.abs(k.start - at) < 0.05));
  if (!clips.length) throw new Error(`That audio is not placed in scene "${activeScene().name}"${at !== undefined ? ` at ${at}s` : ""}.`);
  return clips;
}
const trackChannel = (ch: string) => (ch === "rotation_deg" ? "rotation" : ch === "mouth" ? VISEME_CHANNEL : ch);
function uniqueName(base: string): string {
  const objs = activeScene().objects;
  const n = objs.filter((o) => o.name === base || o.name.startsWith(`${base} `)).length;
  return n === 0 ? base : `${base} ${n + 1}`;
}
function checkRoom(extra: number) {
  if (activeScene().objects.length + extra > MAX_OBJECTS_PER_SCENE)
    throw new Error(`A scene can hold at most ${MAX_OBJECTS_PER_SCENE} objects.`);
}
function findModel(name: string) {
  const models = useAssets.getState().models;
  const lower = name.toLowerCase();
  const m = models.find((x) => x.id === name) ?? models.find((x) => x.name.toLowerCase() === lower) ?? models.find((x) => x.name.toLowerCase().replace(/\.(glb|gltf)$/, "") === lower.replace(/\.(glb|gltf)$/, ""));
  if (!m) throw new Error(`No imported model named "${name}". Available: ${models.map((x) => x.name).join(", ") || "(none, import a GLB first)"}.`);
  return m;
}
const modelOf = (o: SceneObject) => {
  if (o.kind !== "model") throw new Error(`"${o.name}" is not a model (it is a ${o.kind}).`);
  const m = useAssets.getState().models.find((x) => x.id === o.assetId);
  if (!m) throw new Error(`The model of "${o.name}" is not loaded.`);
  return m;
};
const checkTime = (t: number) => {
  const d = activeScene().duration;
  if (t > d + 0.001) throw new Error(`Time ${t}s is after the end of the scene (${d}s). Use set_scene to make it longer first.`);
};

export { describeCommand, isDestructive, validateCommands };

/* ----------------------------- execution ----------------------------- */

function run(c: Command): string {
  const P = proj();
  switch (c.type) {
    case "add_primitive": {
      checkRoom(1);
      const name = c.name ?? uniqueName(c.kind[0]!.toUpperCase() + c.kind.slice(1));
      const o: SceneObject = {
        id: crypto.randomUUID(),
        name: c.name ? uniqueName(c.name) : name,
        kind: "primitive",
        primitive: c.kind,
        position: c.position ?? [0, GROUND_Y[c.kind]!, 0],
        rotation: c.kind === "plane" ? [-Math.PI / 2, 0, 0] : [0, 0, 0],
        scale: c.scale ?? (c.kind === "plane" ? [4, 4, 1] : [1, 1, 1]),
        color: c.color ?? "#cfd3dc",
        visible: true,
      };
      P.addObject(o);
      return `Added ${c.kind} "${o.name}".`;
    }
    case "add_prop": {
      checkRoom(1);
      const p = c.position ?? [0, 0, 0];
      const o = makeProp(c.kind, p[0], p[2], {
        name: uniqueName(c.name ?? PROP_LABEL[c.kind]),
        rot: c.rotation_y_deg !== undefined ? deg(c.rotation_y_deg) : undefined,
        s: c.scale,
        color: c.color,
      });
      o.position = [p[0], p[1], p[2]];
      P.addObject(o);
      return `Added ${c.kind} "${o.name}".`;
    }
    case "add_model": {
      checkRoom(1);
      const m = findModel(c.asset);
      const s = c.height ? (m.height > 0 ? c.height / m.height : m.fitScale) : m.fitScale;
      const o: SceneObject = {
        id: crypto.randomUUID(),
        name: uniqueName(c.name ?? m.name.replace(/\.(glb|gltf)$/i, "")),
        kind: "model",
        assetId: m.id,
        position: c.position ?? [0, 0, 0],
        rotation: [0, deg(c.rotation_y_deg ?? 0), 0],
        scale: [s, s, s],
        color: "#ffffff",
        visible: true,
      };
      P.addObject(o);
      return `Added model "${o.name}" (clips: ${m.animations.join(", ") || "none"}; morphs: ${m.morphTargets.join(", ") || "none"}).`;
    }
    case "update_object": {
      const o = findObject(c.object);
      const patch: Partial<SceneObject> = {};
      if (c.new_name) patch.name = c.new_name;
      if (c.position) patch.position = c.position;
      if (c.rotation_deg) patch.rotation = [deg(c.rotation_deg[0]), deg(c.rotation_deg[1]), deg(c.rotation_deg[2])];
      if (c.scale) patch.scale = c.scale;
      if (c.color) patch.color = c.color;
      if (c.visible !== undefined) patch.visible = c.visible;
      if (!Object.keys(patch).length) throw new Error("Nothing to change.");
      P.updateObject(o.id, patch);
      return `Updated "${c.new_name ?? o.name}".`;
    }
    case "remove_object": {
      const o = findObject(c.object);
      P.removeObject(o.id);
      if (useEditor.getState().selectedId === o.id) useEditor.getState().select(null);
      return `Removed "${o.name}".`;
    }
    case "apply_preset": {
      const p = presetById(c.preset);
      const s = activeScene();
      P.updateScene(s.id, { environment: p.environment, lighting: p.lighting });
      if (c.with_objects !== false) {
        const objs = p.build();
        checkRoom(objs.length);
        P.addObjects(objs);
        return `Applied "${p.label}" look and added ${objs.length} objects.`;
      }
      return `Applied "${p.label}" look.`;
    }
    case "set_environment": {
      const s = activeScene();
      const e = s.environment;
      const bg = { ...e.background };
      if (c.sky_top || c.sky_bottom) bg.type = "sky";
      if (c.sky_top) bg.skyTop = c.sky_top;
      if (c.sky_bottom) bg.skyBottom = c.sky_bottom;
      if (c.background_color) { bg.type = "color"; bg.color = c.background_color; }
      P.updateScene(s.id, {
        environment: {
          background: bg,
          fog: { ...e.fog, ...Object.fromEntries(Object.entries(c.fog ?? {}).filter(([, v]) => v !== undefined)) },
          ground: {
            ...e.ground,
            ...(c.ground_color ? { color: c.ground_color } : {}),
            ...(c.ground_visible !== undefined ? { visible: c.ground_visible } : {}),
          },
        },
      });
      return "Environment updated.";
    }
    case "set_lighting": {
      const s = activeScene();
      const l = s.lighting;
      P.updateScene(s.id, {
        lighting: {
          ambient: c.ambient ?? l.ambient,
          sunIntensity: c.sun_intensity ?? l.sunIntensity,
          sunColor: c.sun_color ?? l.sunColor,
          sunAzimuth: c.sun_azimuth_deg ?? l.sunAzimuth,
          sunElevation: c.sun_elevation_deg ?? l.sunElevation,
          shadows: c.shadows ?? l.shadows,
        },
      });
      return "Lighting updated.";
    }
    case "set_look": {
      const s = activeScene();
      const base = c.preset ? applyLookPreset(s.look, s.lighting, c.preset) : { look: s.look, lighting: s.lighting };
      const l = base.look;
      const o = l.outline;
      P.updateScene(s.id, {
        lighting: base.lighting,
        look: {
          ...l,
          style: c.style ?? l.style,
          reflections: c.reflections ?? l.reflections,
          grade: {
            exposure: c.exposure ?? l.grade.exposure,
            contrast: c.contrast ?? l.grade.contrast,
            saturation: c.saturation ?? l.grade.saturation,
            vignette: c.vignette ?? l.grade.vignette,
          },
          outline: { enabled: c.outline ?? o.enabled, color: c.outline_color ?? o.color, thickness: c.outline_thickness ?? o.thickness },
        },
      });
      return c.preset ? `${c.preset} look applied.` : "Look updated.";
    }
    case "add_caption": {
      checkTime(c.start);
      if (c.end <= c.start) throw new Error("A subtitle must end after it starts.");
      const d = activeScene().duration;
      proj().addCaptions([{ start: c.start, end: Math.min(c.end, d), text: c.text }]);
      return `Subtitle added (${c.start}s to ${Math.min(c.end, d)}s).`;
    }
    case "clear_captions": {
      const s = activeScene();
      proj().removeCaptions(s.captions.map((x) => x.id));
      return "Subtitles removed from this scene.";
    }
    case "set_caption_style": {
      const cur = proj().project!.settings.captions;
      proj().updateSettings({
        captions: {
          ...cur,
          size: c.size ?? cur.size,
          position: c.position ?? cur.position,
          color: c.color ?? cur.color,
          outlineColor: c.outline_color ?? cur.outlineColor,
          outlineWidth: c.outline_width ?? cur.outlineWidth,
          backgroundOpacity: c.background_opacity ?? cur.backgroundOpacity,
          bold: c.bold ?? cur.bold,
        },
      });
      return "Subtitle look updated.";
    }
    case "duplicate_scene": {
      const s = findSceneRef(c.scene);
      P.duplicateScene(s.id);
      return `Scene "${s.name}" duplicated (the copy follows it in the scene list).`;
    }
    case "remove_scene": {
      const s = findSceneRef(c.scene);
      if ((P.project?.scenes.length ?? 0) <= 1) throw new Error("A project needs at least one scene.");
      P.removeScene(s.id);
      return `Removed scene "${s.name}".`;
    }
    case "move_scene": {
      const s = findSceneRef(c.scene);
      P.moveScene(s.id, c.direction === "earlier" ? -1 : 1);
      return `Moved scene "${s.name}" ${c.direction}.`;
    }
    case "set_transition": {
      const s = findSceneRef(c.scene);
      P.updateScene(s.id, { transition: { type: c.kind, duration: c.duration ?? s.transition.duration } });
      return `Scene "${s.name}" now ends with a ${c.kind}.`;
    }
    case "set_project": {
      const patch: Record<string, unknown> = {};
      if (c.aspect) patch.aspect = c.aspect;
      if (c.resolution) patch.resolution = c.resolution;
      if (c.fps) patch.fps = c.fps;
      if (!Object.keys(patch).length) throw new Error("Nothing to change.");
      P.updateSettings(patch);
      return "Video format updated.";
    }
    case "set_background": {
      const s = activeScene();
      const bg = s.environment.background;
      if (c.kind === "image" && !c.texture) throw new Error("kind image needs a texture name.");
      const next = { ...bg, type: c.kind, ...(c.color ? { color: c.color } : {}), ...(c.kind === "image" ? { imageAssetId: findTexture(c.texture!).id } : {}) };
      P.updateScene(s.id, { environment: { ...s.environment, background: next } });
      return `Background is now ${c.kind}${c.kind === "image" ? ` "${c.texture}"` : ""}.`;
    }
    case "duplicate_object": {
      const o = findObject(c.object);
      const id = P.duplicateObject(o.id);
      if (!id) throw new Error(`Could not duplicate "${o.name}".`);
      if (c.name) P.updateObject(id, { name: c.name });
      return `Duplicated "${o.name}"${c.name ? ` as "${c.name}"` : ""}.`;
    }
    case "remove_keyframes": {
      const o = findObject(c.object);
      const s = activeScene();
      const tracks = s.tracks.filter((t) => t.object === o.id && (!c.channel || t.channel === trackChannel(c.channel)));
      if (!tracks.length) throw new Error(`"${o.name}" has no keyframes${c.channel ? ` on ${c.channel}` : ""}. Channels in use: ${[...new Set(s.tracks.filter((t) => t.object === o.id).map((t) => t.channel))].join(", ") || "none"}.`);
      const ranged = c.from !== undefined || c.to !== undefined;
      for (const t of tracks) {
        if (ranged) P.replaceKeys(o.id, t.channel, c.from ?? 0, c.to ?? 3600, []);
        else P.deleteTrack(t.id);
      }
      return `Removed keyframes of "${o.name}" (${tracks.length} channel${tracks.length === 1 ? "" : "s"}).`;
    }
    case "remove_clip": {
      const o = findObject(c.object);
      const hits = activeScene().clips.filter((k) => k.object === o.id && (!c.clip || k.clip.toLowerCase() === c.clip.toLowerCase()) && (c.start === undefined || Math.abs(k.start - c.start) < 0.05));
      if (!hits.length) throw new Error(`No matching animation clip on "${o.name}".`);
      hits.forEach((k) => P.removeClip(k.id));
      return `Removed ${hits.length} clip(s) from "${o.name}".`;
    }
    case "set_bone": {
      const o = findObject(c.object);
      const m = modelOf(o);
      const bone = pick(m.boneNames, c.bone, "bone");
      const v = c.rotation_deg.map(deg);
      if (c.time !== undefined) {
        checkTime(c.time);
        P.setKey(o.id, `bone:${bone}`, c.time, v, { initial: [...(o.character?.bones?.[bone] ?? [0, 0, 0])] });
        return `Keyed bone "${bone}" of "${o.name}" at ${c.time}s.`;
      }
      const cur = o.character ?? DEFAULT_CHARACTER;
      P.updateObject(o.id, { character: { ...DEFAULT_CHARACTER, ...cur, bones: { ...cur.bones, [bone]: [v[0]!, v[1]!, v[2]!] } } });
      return `Posed bone "${bone}" of "${o.name}".`;
    }
    case "set_character": {
      const o = findObject(c.object);
      const m = modelOf(o);
      const cur = o.character ?? DEFAULT_CHARACTER;
      const materials = { ...cur.materials };
      const matKeys = m.materials.map((x) => x.key);
      const edit = (key: string, fn: (n: { color?: string; toon?: boolean; textureAssetId?: string }) => void) => {
        const n = { ...(materials[key] ?? {}) };
        fn(n);
        if (Object.keys(n).length) materials[key] = n;
        else delete materials[key];
      };
      if (c.toon !== undefined) for (const key of matKeys) edit(key, (n) => (c.toon ? (n.toon = true) : delete n.toon));
      for (const mo of c.materials ?? []) {
        const key = pick(matKeys, mo.material, "material");
        edit(key, (n) => {
          if (mo.color) n.color = mo.color;
          if (mo.toon !== undefined) (mo.toon ? (n.toon = true) : delete n.toon);
          if (mo.texture) n.textureAssetId = findTexture(mo.texture).id;
        });
      }
      const hidden = new Set(cur.hiddenMeshes);
      for (const h of c.hide_meshes ?? []) hidden.add(pick(m.meshNames, h, "mesh"));
      for (const h of c.show_meshes ?? []) hidden.delete(pick(m.meshNames, h, "mesh"));
      P.updateObject(o.id, { character: { ...DEFAULT_CHARACTER, ...cur, materials, hiddenMeshes: [...hidden] } });
      return `Character "${o.name}" updated.`;
    }
    case "set_texture": {
      const o = findObject(c.object);
      const m = modelOf(o);
      const tex = findTexture(c.texture);
      const cur = o.character ?? DEFAULT_CHARACTER;
      const keys = c.material ? [pick(m.materials.map((x) => x.key), c.material, "material")] : m.materials.map((x) => x.key);
      const materials = { ...cur.materials };
      for (const k of keys) materials[k] = { ...(materials[k] ?? {}), textureAssetId: tex.id };
      P.updateObject(o.id, { character: { ...DEFAULT_CHARACTER, ...cur, materials } });
      return `Texture "${tex.name}" applied to ${keys.length} material(s) of "${o.name}".`;
    }
    case "set_lipsync_rig": {
      const o = findObject(c.object);
      const m = modelOf(o);
      let ls;
      if (c.mode === "auto") ls = detectRig(m.morphTargets, m.boneNames);
      else if (c.mode === "none") ls = { mode: "none" as const, morphs: {} };
      else if (c.mode === "morph") {
        const morphs = autoMapMorphs(m.morphTargets);
        if (!morphs.A) throw new Error(`"${m.name}" has no mouth blendshapes. Use jaw or sprite.`);
        ls = { mode: "morph" as const, morphs };
      } else if (c.mode === "jaw") {
        const bone = c.jaw_bone ? pick(m.boneNames, c.jaw_bone, "bone") : findJawBone(m.boneNames);
        if (!bone) throw new Error(`"${m.name}" has no jaw bone. Give jaw_bone, or use sprite.`);
        ls = { mode: "jaw" as const, morphs: {}, jaw: { bone, axis: "x" as const, angle: 0.35 } };
      } else {
        const bone = c.sprite_bone ? pick(m.boneNames, c.sprite_bone, "bone") : (findHeadBone(m.boneNames) ?? m.boneNames[0]);
        if (!bone) throw new Error(`"${m.name}" has no bones to attach a drawn mouth to.`);
        ls = { mode: "sprite" as const, morphs: {}, sprite: { bone, offset: [0, 0, 0.1] as [number, number, number], size: 0.2, color: "#3b0d12" } };
      }
      const cur = o.character ?? DEFAULT_CHARACTER;
      P.updateObject(o.id, { character: { ...DEFAULT_CHARACTER, ...cur, lipsync: ls } });
      return `Lip-sync rig of "${o.name}": ${ls.mode}.`;
    }
    case "generate_lipsync": {
      const o = findObject(c.object);
      modelOf(o);
      const n = generateFromAudio(o.id, c.sensitivity ?? 0.5);
      if (n === 0) throw new Error("No voice audio in this scene to analyse. Place a voice clip first (place_audio with kind voice).");
      return `Wrote ${n} mouth keys for "${o.name}" from the voice.`;
    }
    case "add_audio_track": {
      const id = addTrack(c.kind);
      if (c.name) P.updateAudioTrack(id, { name: c.name });
      return `Added ${c.kind} track${c.name ? ` "${c.name}"` : ""}.`;
    }
    case "place_audio": {
      const a = findAudio(c.asset);
      checkTime(c.start);
      const kind = c.kind ?? "voice";
      let trackId: string;
      if (c.track) {
        const t = activeScene().audioTracks.find((x) => x.id === c.track || x.name.toLowerCase() === c.track!.toLowerCase());
        if (!t) throw new Error(`No audio track "${c.track}". Tracks: ${activeScene().audioTracks.map((x) => x.name).join(", ") || "none (use add_audio_track or leave track out)"}.`);
        trackId = t.id;
      } else trackId = ensureTrack(kind);
      const clipId = placeAsset(a.id, trackId, c.start);
      if (!clipId) throw new Error(`Audio "${baseName(a.path)}" could not be placed (is it loaded?).`);
      const clip = activeScene().audioClips.find((k) => k.id === clipId)!;
      const patch = { ...(c.length ? { length: c.length } : {}), ...(c.volume !== undefined ? { volume: c.volume } : {}), ...(c.fade_in !== undefined ? { fadeIn: c.fade_in } : {}), ...(c.fade_out !== undefined ? { fadeOut: c.fade_out } : {}) };
      if (Object.keys(patch).length) P.updateAudioClip(clipId, { ...clampClip(clip, patch), ...(patch.volume !== undefined ? { volume: patch.volume } : {}), ...(patch.fadeIn !== undefined ? { fadeIn: patch.fadeIn } : {}), ...(patch.fadeOut !== undefined ? { fadeOut: patch.fadeOut } : {}) });
      return `Placed "${baseName(a.path)}" at ${c.start}s on a ${kind} track.`;
    }
    case "set_audio_clip": {
      const a = findAudio(c.asset);
      const clips = findAudioClips(a.id, c.at);
      if (clips.length > 1) throw new Error(`"${baseName(a.path)}" is placed ${clips.length} times. Give at: the start time of the clip to change (${clips.map((k) => k.start).join(", ")}).`);
      const k = clips[0]!;
      const patch = { ...(c.start !== undefined ? { start: c.start } : {}), ...(c.length ? { length: c.length } : {}) };
      P.updateAudioClip(k.id, { ...clampClip(k, patch), ...(c.volume !== undefined ? { volume: c.volume } : {}), ...(c.fade_in !== undefined ? { fadeIn: c.fade_in } : {}), ...(c.fade_out !== undefined ? { fadeOut: c.fade_out } : {}) });
      return `Audio clip "${baseName(a.path)}" updated.`;
    }
    case "remove_audio_clip": {
      const a = findAudio(c.asset);
      const clips = findAudioClips(a.id, c.at);
      P.removeAudioClips(clips.map((k) => k.id));
      return `Removed ${clips.length} clip(s) of "${baseName(a.path)}".`;
    }
    case "set_audio_track": {
      const t = activeScene().audioTracks.find((x) => x.id === c.track || x.name.toLowerCase() === c.track.toLowerCase());
      if (!t) throw new Error(`No audio track "${c.track}". Tracks: ${activeScene().audioTracks.map((x) => x.name).join(", ") || "none"}.`);
      P.updateAudioTrack(t.id, { ...(c.volume !== undefined ? { volume: c.volume } : {}), ...(c.mute !== undefined ? { mute: c.mute } : {}) });
      return `Audio track "${t.name}" updated.`;
    }
    case "fit_scene_to_audio": {
      sceneToFitAudio();
      return `Scene length is now ${activeScene().duration}s.`;
    }
    case "set_camera": {
      const s = activeScene();
      P.updateScene(s.id, { camera: { position: c.position, target: c.target, fov: c.fov ?? s.camera?.fov ?? 50 } });
      useEditor.getState().sendCameraCmd("go");
      return "Scene camera set.";
    }
    case "add_scene": {
      P.addScene();
      const id = proj().activeSceneId!;
      const patch: Partial<Scene> = {};
      if (c.name) patch.name = c.name;
      if (c.duration) patch.duration = c.duration;
      if (Object.keys(patch).length) proj().updateScene(id, patch);
      useEditor.getState().select(null);
      return `Added scene "${c.name ?? activeScene().name}" and opened it. (Undo empties a new scene; remove it in the scene list if unwanted.)`;
    }
    case "select_scene": {
      const scenes = P.project?.scenes ?? [];
      const lower = c.scene.toLowerCase();
      const s = scenes.find((x) => x.id === c.scene) ?? scenes.find((x) => x.name.toLowerCase() === lower);
      if (!s) throw new Error(`No scene "${c.scene}". Scenes: ${scenes.map((x) => x.name).join(", ")}.`);
      P.selectScene(s.id);
      useEditor.getState().select(null);
      return `Opened scene "${s.name}".`;
    }
    case "set_scene": {
      const s = activeScene();
      const patch: Partial<Scene> = {};
      if (c.name) patch.name = c.name;
      if (c.duration) patch.duration = c.duration;
      if (!Object.keys(patch).length) throw new Error("Nothing to change.");
      P.updateScene(s.id, patch);
      return `Scene updated${c.duration ? ` (length ${c.duration}s)` : ""}.`;
    }
    case "set_keyframe": {
      const o = findObject(c.object);
      checkTime(c.time);
      const v = c.channel === "rotation_deg" ? c.value.map(deg) : [...c.value];
      P.setKey(o.id, c.channel === "rotation_deg" ? "rotation" : c.channel, c.time, v, {
        ease: c.ease,
        initial: c.channel === "position" ? [...o.position] : c.channel === "rotation_deg" ? [...o.rotation] : [...o.scale],
      });
      return `Keyed ${c.channel} of "${o.name}" at ${c.time}s.`;
    }
    case "set_expression": {
      const o = findObject(c.object);
      const m = modelOf(o);
      if (!m.morphTargets.includes(c.morph)) throw new Error(`Model "${m.name}" has no morph "${c.morph}". It has: ${m.morphTargets.join(", ") || "none"}.`);
      checkTime(c.time);
      const initial = [o.character?.morphs?.[c.morph] ?? 0];
      P.setKey(o.id, `morph:${c.morph}`, c.time, [c.value], { initial });
      return `Keyed ${c.morph}=${c.value} on "${o.name}" at ${c.time}s.`;
    }
    case "set_camera_key": {
      checkTime(c.time);
      const s = activeScene();
      P.setKey("camera", "cam.position", c.time, [...c.position], { initial: s.camera ? [...s.camera.position] : [...c.position] });
      P.setKey("camera", "cam.target", c.time, [...c.target], { initial: s.camera ? [...s.camera.target] : [...c.target] });
      P.setKey("camera", "cam.fov", c.time, [c.fov ?? s.camera?.fov ?? 50], { initial: [s.camera?.fov ?? c.fov ?? 50] });
      return `Keyed camera at ${c.time}s.`;
    }
    case "add_animation_clip": {
      const o = findObject(c.object);
      const m = modelOf(o);
      if (!m.animations.includes(c.clip)) throw new Error(`Model "${m.name}" has no clip "${c.clip}". It has: ${m.animations.join(", ") || "none"}.`);
      checkTime(c.start);
      const d = m.clipDurations[c.clip] ?? 1;
      const speed = c.speed ?? 1;
      const len = c.length ?? Math.min(d / speed, Math.max(0.1, activeScene().duration - c.start));
      P.addClip({ id: crypto.randomUUID(), object: o.id, clip: c.clip, start: c.start, length: len, loop: c.loop ?? true, speed });
      return `Clip "${c.clip}" on "${o.name}" from ${c.start}s for ${len.toFixed(2)}s.`;
    }
    case "set_mouth": {
      const o = findObject(c.object);
      modelOf(o);
      checkTime(c.time);
      const id = VISEME_NAMES.indexOf(c.viseme);
      const vis = VISEMES.find((v) => v.key === c.viseme);
      if (id < 0 || !vis) throw new Error(`Unknown viseme ${c.viseme}.`);
      P.setKey(o.id, VISEME_CHANNEL, c.time, [vis.id, c.viseme === "REST" ? 0 : (c.amount ?? 1)], { ease: "hold" });
      return `Mouth ${c.viseme} on "${o.name}" at ${c.time}s${o.character?.lipsync?.mode && o.character.lipsync.mode !== "none" ? "" : " (note: this character has no lip-sync rig set up yet, so the mouth will not move)"}.`;
    }
  }
}

/**
 * Run a validated batch as one undo step. If any command fails, nothing is changed.
 */
export function executeCommands(commands: Command[]): RunReport {
  const results: CommandResult[] = [];
  const selectedBefore = useEditor.getState().selectedId;
  try {
    proj().runBatch(() => {
      commands.forEach((c, index) => {
        try {
          results.push({ index, type: c.type, ok: true, message: run(c) });
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          results.push({ index, type: c.type, ok: false, message });
          throw new Error(`Command #${index + 1} (${c.type}) failed: ${message}`);
        }
      });
    });
    return { ok: true, applied: true, results };
  } catch (e) {
    useEditor.getState().select(selectedBefore);
    return { ok: false, applied: false, results, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Validate then run. Never throws. */
export function runRawCommands(raw: unknown): RunReport {
  if (!proj().project) return { ok: false, applied: false, results: [], error: "No project is open. Open or create a project in Cartoon Studio first." };
  const { commands, errors } = validateCommands(raw);
  if (errors.length) return { ok: false, applied: false, results: [], error: `Nothing was changed. ${errors.join(" | ")}` };
  return executeCommands(commands);
}

/* ----------------------------- state summary ----------------------------- */

const r2 = (n: number) => Math.round(n * 100) / 100;
const v2 = (v: readonly number[]) => v.map(r2);

/** What an assistant needs to know before it writes commands. Kept small on purpose. */
export function describeStudio() {
  const { project, activeSceneId } = proj();
  const models = useAssets.getState().models;
  if (!project) return { projectOpen: false };
  return {
    projectOpen: true,
    project: { name: project.name, format: `${project.settings.aspect} ${project.settings.resolution} ${project.settings.fps}fps` },
    audioFiles: project.assets.filter((a) => a.kind === "audio").map((a) => ({ name: baseName(a.path), seconds: a.duration ? r2(a.duration) : undefined })),
    images: useAssets.getState().textures.map((t) => t.name),
    activeScene: project.scenes.find((s) => s.id === activeSceneId)?.name,
    scenes: project.scenes.map((s) => ({
      name: s.name,
      active: s.id === activeSceneId,
      duration: s.duration,
      objects: s.objects.slice(0, 80).map((o) => ({
        name: o.name,
        kind: o.kind === "primitive" ? o.primitive : o.kind === "prop" ? o.prop : "model",
        ...(o.kind === "model" ? { model: models.find((m) => m.id === o.assetId)?.name } : {}),
        position: v2(o.position),
        scaleY: r2(o.scale[1]),
        ...(o.visible ? {} : { hidden: true }),
        ...(o.kind === "model" && o.character?.lipsync && o.character.lipsync.mode !== "none" ? { lipsync: o.character.lipsync.mode } : {}),
      })),
      objectCount: s.objects.length,
      transition: s.transition.type === "fade" ? `fade ${s.transition.duration}s` : "cut",
      look: s.look.style,
      audioTracks: s.audioTracks.map((t) => ({ name: t.name, kind: t.kind, volume: t.volume, mute: t.mute })),
      audioClips: s.audioClips.map((k) => ({ audio: baseName(project.assets.find((a) => a.id === k.asset)?.path ?? "?"), track: s.audioTracks.find((t) => t.id === k.track)?.name, start: r2(k.start), length: r2(k.length), volume: k.volume })),
      subtitles: s.captions.length,
      keyframeTracks: s.tracks.length,
      animationClips: s.clips.length,
      camera: s.camera ? { position: v2(s.camera.position), target: v2(s.camera.target), fov: s.camera.fov } : null,
    })),
    models: models.map((m) => ({
      name: m.name,
      heightMetresAtScale1: r2(m.height),
      clips: m.animations.map((a) => ({ name: a, seconds: r2(m.clipDurations[a] ?? 0) })),
      morphs: m.morphTargets,
      bones: m.boneNames.slice(0, 120),
      meshes: m.meshNames.slice(0, 60),
      materials: m.materials.map((x) => x.key).slice(0, 60),
    })),
    propKinds: Object.keys(PROP_LABEL),
    presets: ["village", "forest", "school", "house", "city", "garden", "street"],
    note: "Ground is y=0. Camera default looks at the origin from about [6,5,8].",
  };
}

export { DEFAULT_CHARACTER };
