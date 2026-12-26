import type { ModelInfo } from "./models";

export interface ReportItem {
  level: "ok" | "warn" | "info";
  title: string;
  detail: string;
}

const MOUTH_MORPH = /mouth|jaw|viseme|lip|phoneme|^(aa|ih|ou|ee|oh)$/i;
const JAW_BONE = /jaw|chin|mouth/i;
const EYE_MORPH = /blink|eye|brow/i;

export const mouthMorphsOf = (m: ModelInfo) => m.morphTargets.filter((n) => MOUTH_MORPH.test(n));
export const jawBonesOf = (m: ModelInfo) => m.boneNames.filter((n) => JAW_BONE.test(n));

/** Plain-language compatibility report for a model. Advisory only: nothing here blocks use. */
export function buildReport(m: ModelInfo): ReportItem[] {
  const out: ReportItem[] = [];
  const lower = m.boneNames.map((b) => b.toLowerCase());
  const humanKeys = ["hip", "spine", "head", "arm", "leg"].filter((k) => lower.some((b) => b.includes(k)));

  if (m.bones === 0) {
    out.push({ level: "warn", title: "No skeleton", detail: "This model has no bones, so it can be moved and scaled but not posed or animated with clips. Fine for houses, trees and props." });
  } else {
    out.push({
      level: humanKeys.length >= 4 ? "ok" : "info",
      title: `Skeleton: ${m.bones} bones`,
      detail: humanKeys.length >= 4
        ? "Looks like a humanoid rig (hips, spine, head, arms, legs found). Walk/run clips from the same rig family should work."
        : "Has bones, but the names do not look like a standard humanoid rig. Clips from other characters may not fit.",
    });
  }

  if (m.animations.length) {
    out.push({ level: "ok", title: `${m.animations.length} built-in animation${m.animations.length > 1 ? "s" : ""}`, detail: m.animations.join(", ") });
  } else if (m.bones > 0) {
    out.push({ level: "info", title: "No built-in animations", detail: "You can pose bones by hand now, and reuse clips from other models in Phase 5." });
  }

  if (m.morphTargets.length) {
    const eyes = m.morphTargets.filter((n) => EYE_MORPH.test(n));
    out.push({
      level: "ok",
      title: `${m.morphTargets.length} expression morph${m.morphTargets.length > 1 ? "s" : ""}`,
      detail: `${m.morphTargets.join(", ")}${eyes.length ? " (eye/brow controls found)" : ""}`,
    });
  } else {
    out.push({ level: "info", title: "No expression morphs", detail: "Facial expressions need morph targets (blendshapes). This model has none." });
  }

  const mouth = mouthMorphsOf(m);
  const jaw = jawBonesOf(m);
  if (mouth.length) {
    out.push({ level: "ok", title: "Lip-sync ready (mouth morphs)", detail: `Mouth shapes found: ${mouth.join(", ")}. Phase 7 can drive these from the voice-over.` });
  } else if (jaw.length) {
    out.push({ level: "ok", title: "Lip-sync possible (jaw bone)", detail: `Jaw bone found: ${jaw.join(", ")}. Phase 7 can open and close it with the voice. No fine mouth shapes (O, E, M).` });
  } else {
    out.push({ level: "warn", title: "No mouth controls for lip-sync", detail: "No mouth morph or jaw bone found. For talking characters pick a model with mouth morphs or a jaw bone, or use a mouth-texture swap (Phase 7)." });
  }

  if (m.fitScale !== 1) {
    out.push({ level: "info", title: "Unusual size", detail: `Model is not about 2 units tall; it is auto-scaled by ${m.fitScale.toFixed(3)} when placed.` });
  }
  return out;
}
