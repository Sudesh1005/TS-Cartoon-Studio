import type { CaptionStyle, Scene } from "@cartoon/schema";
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
): void {
  const g = out.getContext("2d", { alpha: false })!;
  g.drawImage(picture, 0, 0, out.width, out.height);
  const cap = captions ? activeCaption(captions.scene.captions, captions.t) : undefined;
  if (cap && captions) drawCaption(g, out.width, out.height, cap.text, captions.style);
  if (black > 0) {
    g.fillStyle = `rgba(0,0,0,${black})`;
    g.fillRect(0, 0, out.width, out.height);
  }
}
