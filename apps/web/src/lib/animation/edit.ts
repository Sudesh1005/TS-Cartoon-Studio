import type { SceneObject } from "@cartoon/schema";
import { useEditor } from "../../store/editor";
import { usePlayback } from "../../store/playback";
import { useProject } from "../../store/project";
import { keyIndexAt, trackFor, type Vec3 } from "./evaluate";

/**
 * Edit routing. When a property is animated (it has keyframes), editing it at the
 * playhead writes a keyframe. Otherwise the edit changes the object's static value,
 * unless Auto-key is on, which then keys it.
 */

const state = () => useProject.getState();
const sceneNow = () => state().project?.scenes.find((s) => s.id === state().activeSceneId);
const fpsNow = () => state().project?.settings.fps ?? 30;

export const timeNow = () => usePlayback.getState().time;
export const keyEps = () => 0.5 / fpsNow();

export function isAnimated(objectId: string, channel: string): boolean {
  const sc = sceneNow();
  return !!sc && !!trackFor(sc.tracks, objectId, channel);
}

type TransformPatch = Partial<Pick<SceneObject, "position" | "rotation" | "scale">>;

export function editTransform(objectId: string, patch: TransformPatch, o: { key?: string; live?: boolean } = {}): void {
  const sc = sceneNow();
  const obj = sc?.objects.find((x) => x.id === objectId);
  if (!sc || !obj) return;
  const auto = useEditor.getState().autoKey;
  const base: TransformPatch = {};

  for (const prop of ["position", "rotation", "scale"] as const) {
    const v = patch[prop];
    if (!v) continue;
    if (isAnimated(objectId, prop) || auto) {
      state().setKey(objectId, prop, timeNow(), v, { key: o.key ? `${o.key}:${prop}` : undefined, live: o.live, initial: obj[prop] });
    } else base[prop] = v;
  }
  if (Object.keys(base).length) {
    if (o.live) state().liveUpdate(objectId, base);
    else state().updateObject(objectId, base, o.key);
  }
}

/** True if the edit was turned into a keyframe (the caller then must not also change the base value). */
export function keyIfAnimated(objectId: string, channel: string, value: number[], o: { key?: string } = {}): boolean {
  if (!isAnimated(objectId, channel) && !useEditor.getState().autoKey) return false;
  const base = baseValueOf(objectId, channel);
  state().setKey(objectId, channel, timeNow(), value, { key: o.key, initial: base });
  return true;
}

/** Static (un-animated) value of a channel, used as the starting key of a new track. */
export function baseValueOf(objectId: string, channel: string): number[] | undefined {
  const obj = sceneNow()?.objects.find((x) => x.id === objectId);
  if (!obj) return undefined;
  if (channel === "position" || channel === "rotation" || channel === "scale") return obj[channel];
  if (channel === "visible") return [obj.visible ? 1 : 0];
  if (channel.startsWith("morph:")) return [obj.character?.morphs[channel.slice(6)] ?? 0];
  if (channel.startsWith("bone:")) return obj.character?.bones[channel.slice(5)] ?? [0, 0, 0];
  return undefined;
}

/** Toggle a keyframe on a channel at the playhead: remove it if there is one, else add it. */
export function toggleKey(objectId: string, channel: string, currentValue: number[]): void {
  const sc = sceneNow();
  const tr = sc && trackFor(sc.tracks, objectId, channel);
  const t = timeNow();
  const i = tr ? keyIndexAt(tr.keys, t, keyEps()) : -1;
  if (tr && i >= 0) state().deleteKey(tr.id, i);
  else state().setKey(objectId, channel, t, currentValue, { initial: currentValue });
}

/** Key position, rotation and scale of an object at the playhead (the K shortcut). */
export function keyTransform(objectId: string, shown: { position: Vec3; rotation: Vec3; scale: Vec3 }): void {
  const t = timeNow();
  for (const prop of ["position", "rotation", "scale"] as const) {
    state().setKey(objectId, prop, t, shown[prop], { initial: shown[prop] });
  }
}
