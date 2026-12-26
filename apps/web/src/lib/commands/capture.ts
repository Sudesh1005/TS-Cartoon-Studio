import type { Camera, Scene, WebGLRenderer } from "three";

/** The editor viewport registers itself here so the assistant can be shown what the scene looks like. */
let view: { gl: WebGLRenderer; scene: Scene; camera: Camera } | null = null;
export const setCaptureView = (v: typeof view) => {
  view = v;
};

/** JPEG of the editor viewport as base64 (no data: prefix), at most maxWidth pixels wide. */
export function captureViewport(maxWidth = 960): { base64: string; width: number; height: number } | null {
  if (!view) return null;
  const { gl, scene, camera } = view;
  gl.render(scene, camera); // draw now: the canvas does not keep its picture between frames
  const src = gl.domElement;
  if (!src.width || !src.height) return null;
  const k = Math.min(1, maxWidth / src.width);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(src.width * k));
  c.height = Math.max(1, Math.round(src.height * k));
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const url = c.toDataURL("image/jpeg", 0.8);
  return { base64: url.slice(url.indexOf(",") + 1), width: c.width, height: c.height };
}
