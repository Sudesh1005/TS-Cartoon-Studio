import type { Lighting, Look } from "@cartoon/schema";

export type LookPresetId = "cartoon" | "realistic";

export const NEUTRAL_GRADE: Look["grade"] = { exposure: 1, contrast: 1, saturation: 1, vignette: 0 };

/**
 * One click that sets the whole look of a scene (and, for realistic, the lighting that suits it).
 * Cartoon: toon shading, ink line, no grading. Realistic: PBR materials, image-based light, filmic tone mapping,
 * no ink line, a low warm sun, a little contrast and vignette.
 */
export function applyLookPreset(look: Look, lighting: Lighting, id: LookPresetId): { look: Look; lighting: Lighting } {
  if (id === "cartoon") {
    return {
      look: { ...look, style: "cartoon", reflections: 0.5, grade: { ...NEUTRAL_GRADE }, outline: { ...look.outline, enabled: true } },
      lighting,
    };
  }
  return {
    look: { ...look, style: "realistic", reflections: 0.5, grade: { exposure: 0.85, contrast: 1.08, saturation: 1.05, vignette: 0.25 }, outline: { ...look.outline, enabled: false } },
    lighting: { ...lighting, ambient: 0.15, sunIntensity: 1.8, sunColor: "#fff1dc", sunElevation: 32, shadows: true },
  };
}

/** CSS / canvas filter string for the grade (null when nothing changes). Same numbers in the editor and the export. */
export function gradeFilter(g: Look["grade"]): string | null {
  return g.contrast === 1 && g.saturation === 1 ? null : `contrast(${g.contrast}) saturate(${g.saturation})`;
}
