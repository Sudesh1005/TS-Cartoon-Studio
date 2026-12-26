import type { Keyframe, Lipsync } from "@cartoon/schema";

/**
 * Mouth shapes (visemes). Few on purpose: a cartoon mouth only needs these.
 * The Tamil letters are a hint for picking the shape while listening.
 */
export interface Viseme {
  id: number;
  key: string;
  label: string;
  /** Short label for timeline chips. */
  letter: string;
  hint: string;
  /** How open the jaw is for this shape, 0..1. */
  open: number;
}

export const VISEMES: readonly Viseme[] = [
  { id: 0, key: "REST", label: "Rest (closed)", letter: "–", hint: "silence", open: 0 },
  { id: 1, key: "A", label: "A (wide open)", letter: "A", hint: "அ ஆ", open: 1 },
  { id: 2, key: "E", label: "E (half open, wide)", letter: "E", hint: "எ ஏ ஐ", open: 0.55 },
  { id: 3, key: "I", label: "I (narrow, smile)", letter: "I", hint: "இ ஈ", open: 0.35 },
  { id: 4, key: "O", label: "O (round)", letter: "O", hint: "ஒ ஓ ஔ", open: 0.75 },
  { id: 5, key: "U", label: "U (small round)", letter: "U", hint: "உ ஊ", open: 0.45 },
  { id: 6, key: "MBP", label: "M / B / P (lips shut)", letter: "M", hint: "ம ப", open: 0 },
  { id: 7, key: "FV", label: "F / V (teeth on lip)", letter: "F", hint: "வ ஃப", open: 0.2 },
];

export const VISEME_CHANNEL = "viseme";
/** Seconds over which the mouth moves from one shape to the next, ending on the key. */
export const VISEME_BLEND = 0.06;

/** Weight of every viseme at time t. A key is [visemeId, amount 0..1]. */
export function visemeWeights(keys: readonly Keyframe[], t: number): Record<number, number> {
  const out: Record<number, number> = {};
  if (!keys.length) return out;
  const add = (k: Keyframe, w: number) => {
    const id = Math.round(k.v[0] ?? 0);
    out[id] = (out[id] ?? 0) + (k.v[1] ?? 1) * w;
  };
  let lo = -1;
  let hi = keys.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid]!.t <= t) lo = mid;
    else hi = mid;
  }
  const cur = lo >= 0 ? keys[lo] : undefined;
  const next = lo + 1 < keys.length ? keys[lo + 1] : undefined;
  const smooth = (x: number) => x * x * (3 - 2 * x);
  if (!cur) {
    if (next && t > next.t - VISEME_BLEND) add(next, smooth((t - (next.t - VISEME_BLEND)) / VISEME_BLEND));
    return out;
  }
  if (next) {
    const w = Math.min(VISEME_BLEND, (next.t - cur.t) / 2);
    const m = t > next.t - w ? smooth((t - (next.t - w)) / w) : 0;
    add(cur, 1 - m);
    if (m > 0) add(next, m);
  } else add(cur, 1);
  return out;
}

/* ---------- rig mapping ---------- */

type MorphMap = Lipsync["morphs"];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Guess a viseme -> morph map from the morph target names (Oculus/ReadyPlayerMe, ARKit, or generic). */
export function autoMapMorphs(names: readonly string[]): MorphMap {
  const byNorm = new Map(names.map((n) => [norm(n), n]));
  const find = (...cands: string[]) => {
    for (const c of cands) {
      const hit = byNorm.get(norm(c));
      if (hit) return hit;
    }
    return undefined;
  };
  const out: MorphMap = {};
  const put = (key: string, parts: [string | undefined, number][]) => {
    const list = parts.filter((p): p is [string, number] => !!p[0]).map(([morph, weight]) => ({ morph, weight }));
    if (list.length) out[key] = list;
  };

  // Oculus / Ready Player Me visemes
  const ov = (n: string) => find(`viseme_${n}`, `v_${n}`);
  if (ov("aa") || ov("E") || ov("O")) {
    put("A", [[ov("aa"), 1]]);
    put("E", [[ov("E"), 1]]);
    put("I", [[ov("I"), 1]]);
    put("O", [[ov("O"), 1]]);
    put("U", [[ov("U"), 1]]);
    put("MBP", [[ov("PP"), 1]]);
    put("FV", [[ov("FF"), 1]]);
    return out;
  }

  // VRoid / VRM avatars: Fcl_MTH_A, _I, _U, _E, _O, _Close
  const vr = (s: string) => names.find((n) => new RegExp('fcl_mth_' + s + '$', 'i').test(n));
  if (vr('A') && vr('O')) {
    put('A', [[vr('A'), 1]]);
    put('E', [[vr('E'), 1]]);
    put('I', [[vr('I'), 1]]);
    put('O', [[vr('O'), 1]]);
    put('U', [[vr('U'), 1]]);
    put('MBP', [[vr('Close'), 1]]);
    put('FV', [[vr('I'), 0.4]]);
    return out;
  }

  // ARKit blendshapes
  const jaw = find("jawOpen");
  if (jaw) {
    put("A", [[jaw, 1]]);
    put("E", [[jaw, 0.4], [find("mouthSmileLeft", "mouthSmile"), 0.5], [find("mouthSmileRight"), 0.5]]);
    put("I", [[jaw, 0.2], [find("mouthSmileLeft", "mouthSmile"), 0.8], [find("mouthSmileRight"), 0.8]]);
    put("O", [[jaw, 0.45], [find("mouthFunnel"), 0.8]]);
    put("U", [[jaw, 0.2], [find("mouthPucker"), 0.9]]);
    put("MBP", [[find("mouthClose"), 1], [find("mouthPressLeft"), 0.5], [find("mouthPressRight"), 0.5]]);
    put("FV", [[find("mouthRollLower"), 0.8], [jaw, 0.1]]);
    return out;
  }

  // Generic: one "mouth open" morph, maybe individual vowels.
  const open = names.find((n) => /(mouth|jaw)[\s_-]*(open|a\b)|^open$|^mouth$/i.test(n)) ?? find("aa", "a", "ah");
  const vowel = (v: string) => names.find((n) => new RegExp(`(^|[^a-z])${v}($|[^a-z])`, "i").test(n) && /mouth|viseme|lip|^[aeiou]$/i.test(n));
  if (open) put("A", [[open, 1]]);
  for (const v of ["E", "I", "O", "U"]) put(v, [[vowel(v), 1]]);
  if (open) {
    if (!out.E) put("E", [[open, 0.5]]);
    if (!out.O) put("O", [[open, 0.7]]);
    if (!out.U) put("U", [[open, 0.4]]);
    if (!out.I) put("I", [[open, 0.3]]);
    put("FV", [[open, 0.2]]);
  }
  put("MBP", [[find("mouthClosed", "mouthClose", "closed", "mouthShut")]].map(([m]) => [m, 1] as [string | undefined, number]));
  return out;
}

export function findJawBone(bones: readonly string[]): string | undefined {
  return bones.find((b) => /jaw|mandible|chin/i.test(b));
}

export function findHeadBone(bones: readonly string[]): string | undefined {
  return bones.find((b) => /^head$|(^|[^a-z])head($|[^a-z])/i.test(b)) ?? bones.find((b) => /head/i.test(b));
}

/** Best starting rig for a model: morphs, else a jaw bone, else a drawn mouth on the head. */
export function detectRig(morphNames: readonly string[], boneNames: readonly string[]): Lipsync {
  const morphs = autoMapMorphs(morphNames);
  if (morphs.A) return { mode: "morph", morphs };
  const jaw = findJawBone(boneNames);
  if (jaw) return { mode: "jaw", morphs: {}, jaw: { bone: jaw, axis: "x", angle: 0.35 } };
  const head = findHeadBone(boneNames) ?? boneNames[0];
  return {
    mode: head ? "sprite" : "none",
    morphs: {},
    sprite: head ? { bone: head, offset: [0, 0, 0.1], size: 0.2, color: "#3b0d12" } : undefined,
  };
}

/** What the rig must do for the given viseme weights. */
export function lipPose(
  ls: Lipsync | undefined,
  weights: Record<number, number>,
): { morphs: Record<string, number>; bones: Record<string, [number, number, number]> } {
  const morphs: Record<string, number> = {};
  const bones: Record<string, [number, number, number]> = {};
  if (!ls || ls.mode === "none") return { morphs, bones };
  if (ls.mode === "morph") {
    for (const [id, w] of Object.entries(weights)) {
      const v = VISEMES[Number(id)];
      if (!v || w <= 0) continue;
      for (const { morph, weight } of ls.morphs[v.key] ?? []) morphs[morph] = Math.min(1, (morphs[morph] ?? 0) + w * weight);
    }
  } else if (ls.mode === "jaw" && ls.jaw) {
    let open = 0;
    for (const [id, w] of Object.entries(weights)) open += w * (VISEMES[Number(id)]?.open ?? 0);
    const r: [number, number, number] = [0, 0, 0];
    r[{ x: 0, y: 1, z: 2 }[ls.jaw.axis]] = Math.min(1, open) * ls.jaw.angle;
    bones[ls.jaw.bone] = r;
  }
  return { morphs, bones };
}
