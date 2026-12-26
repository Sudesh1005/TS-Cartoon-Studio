import type { Ease, Keyframe, Scene, Track } from "@cartoon/schema";
import { VISEME_CHANNEL, visemeWeights } from "../lipsync/visemes";

/**
 * Animation engine. A pure function of (scene data, time): no React, no three.js,
 * no wall clock. The editor preview AND the final renderer both call this, so
 * what you see while editing is exactly what gets rendered.
 */

export type Vec3 = [number, number, number];

export interface ObjectPose {
  position?: Vec3;
  rotation?: Vec3;
  scale?: Vec3;
  visible?: boolean;
  morphs: Record<string, number>;
  /** Extra rotation (radians) on top of the rest pose, same meaning as CharacterState.bones. */
  bones: Record<string, Vec3>;
  /** Lip-sync: weight of each viseme (see lipsync/visemes.ts). Undefined if the object has no viseme track. */
  viseme?: Record<number, number>;
  /** Built-in clip playing at this time, with the time inside the clip. */
  clip: { name: string; time: number } | null;
}

export interface CameraPose {
  position?: Vec3;
  target?: Vec3;
  fov?: number;
}

export interface ScenePose {
  objects: Map<string, ObjectPose>;
  camera?: CameraPose;
}

export function applyEase(ease: Ease, u: number): number {
  switch (ease) {
    case "linear":
      return u;
    case "ease":
      return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; // cubic in-out
    case "easeIn":
      return u * u;
    case "easeOut":
      return 1 - (1 - u) * (1 - u);
    case "hold":
      return 0;
  }
}

/** Value of a sorted key list at time t. Holds the first/last value outside the range. */
export function sampleKeys(keys: readonly Keyframe[], t: number): number[] | null {
  const n = keys.length;
  if (n === 0) return null;
  const first = keys[0]!;
  const last = keys[n - 1]!;
  if (t <= first.t) return first.v;
  if (t >= last.t) return last.v;

  let lo = 0;
  let hi = n - 1; // invariant: keys[lo].t <= t < keys[hi].t
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid]!.t <= t) lo = mid;
    else hi = mid;
  }
  const a = keys[lo]!;
  const b = keys[hi]!;
  const k = applyEase(a.ease, (t - a.t) / (b.t - a.t));
  return a.v.map((x, i) => x + ((b.v[i] ?? x) - x) * k);
}

const v3 = (v: number[]): Vec3 => [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0];

/** Index of the key at time t (within `eps` seconds), or -1. */
export function keyIndexAt(keys: readonly Keyframe[], t: number, eps: number): number {
  return keys.findIndex((k) => Math.abs(k.t - t) <= eps);
}

export function evaluateScene(
  scene: Pick<Scene, "tracks" | "clips">,
  t: number,
  /** Length in seconds of a model's built-in clip; 0 if unknown. */
  clipDuration: (objectId: string, clip: string) => number = () => 0,
): ScenePose {
  const out: ScenePose = { objects: new Map() };
  const poseOf = (id: string): ObjectPose => {
    let p = out.objects.get(id);
    if (!p) out.objects.set(id, (p = { morphs: {}, bones: {}, clip: null }));
    return p;
  };

  for (const tr of scene.tracks) {
    const v = sampleKeys(tr.keys, t);
    if (!v) continue;

    if (tr.object === "camera") {
      const cam = (out.camera ??= {});
      if (tr.channel === "cam.position") cam.position = v3(v);
      else if (tr.channel === "cam.target") cam.target = v3(v);
      else if (tr.channel === "cam.fov") cam.fov = v[0];
      continue;
    }

    const p = poseOf(tr.object);
    const ch = tr.channel;
    if (ch === VISEME_CHANNEL) {
      p.viseme = visemeWeights(tr.keys, t);
      continue;
    }
    if (ch === "position") p.position = v3(v);
    else if (ch === "rotation") p.rotation = v3(v);
    else if (ch === "scale") p.scale = v3(v);
    else if (ch === "visible") p.visible = (v[0] ?? 1) >= 0.5;
    else if (ch.startsWith("morph:")) p.morphs[ch.slice(6)] = v[0] ?? 0;
    else if (ch.startsWith("bone:")) p.bones[ch.slice(5)] = v3(v);
  }

  // Clips: the latest-started clip that covers t wins.
  const best = new Map<string, Scene["clips"][number]>();
  for (const c of scene.clips) {
    if (t < c.start || t >= c.start + c.length) continue;
    const cur = best.get(c.object);
    if (!cur || c.start >= cur.start) best.set(c.object, c);
  }
  for (const [id, c] of best) {
    const dur = clipDuration(id, c.clip);
    if (dur <= 0) continue;
    const local = (t - c.start) * c.speed;
    poseOf(id).clip = { name: c.clip, time: c.loop ? local % dur : Math.min(local, dur) };
  }
  return out;
}

/* ---------- helpers used by the editor ---------- */

export const trackFor = (tracks: readonly Track[], object: string, channel: string) =>
  tracks.find((tr) => tr.object === object && tr.channel === channel);

/** Insert or replace a key (keeps the list sorted). Returns a new array. */
export function upsertKey(keys: readonly Keyframe[], key: Keyframe, eps: number): Keyframe[] {
  const i = keyIndexAt(keys, key.t, eps);
  const next = keys.map((k) => ({ ...k }));
  if (i >= 0) next[i] = { ...key, t: next[i]!.t, ease: key.ease };
  else next.push(key);
  return next.sort((a, b) => a.t - b.t);
}
