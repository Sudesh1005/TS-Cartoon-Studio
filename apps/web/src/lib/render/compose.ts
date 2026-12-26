import type { CaptionStyle, Look, Scene } from "@cartoon/schema";
import { gradeFilter } from "../lookPresets";
import { activeCaption, drawCaption } from "../captions";

/**
 * Draw a rendered picture into the output canvas. Subtitles (if the scene has any at time t) are drawn on top of the
 * picture, then the fade transition darkens both together (black: 0 = normal, 1 = black).
 */
export function compose(
  out: HTMLCanvasElement,
  picture: HTMLCanvasElement,
  black: number,
  captions?: { scene: Scene; t: number; style: CaptionStyle },
  grade?: Look["grade"],
): void {
  const g = out.getContext("2d", { alpha: false })!;
  const filter = grade ? gradeFilter(grade) : null;
  g.filter = filter ?? "none";
  g.drawImage(picture, 0, 0, out.width, out.height);
  g.filter = "none";
  if (grade && grade.vignette > 0) {
    const cx = out.width / 2;
    const cy = out.height / 2;
    const r = Math.hypot(cx, cy);
    const grad = g.createRadialGradient(cx, cy, r * 0.55, cx, cy, r);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${grade.vignette * 0.75})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, out.width, out.height);
  }
  const cap = captions ? activeCaption(captions.scene.captions, captions.t) : undefined;
  if (cap && captions) drawCaption(g, out.width, out.height, cap.text, captions.style);
  if (black > 0) {
    g.fillStyle = `rgba(0,0,0,${black})`;
    g.fillRect(0, 0, out.width, out.height);
  }
}
