import { useEffect, useRef } from "react";
import { activeCaption, drawCaption, loadCaptionFont } from "../../lib/captions";
import { usePlayback } from "../../store/playback";
import { useActiveScene, useProject } from "../../store/project";

/** Draws the subtitle on top of the output frame guide, exactly as the export will burn it in. */
export default function CaptionPreview() {
  const ref = useRef<HTMLCanvasElement>(null);
  const scene = useActiveScene();
  const style = useProject((s) => s.project?.settings.captions);
  const time = usePlayback((s) => s.time);
  const captions = scene?.captions;

  useEffect(() => {
    const cv = ref.current;
    if (!cv || !style) return;
    let alive = true;
    const paint = () => {
      if (!alive) return;
      const w = Math.max(2, Math.round(cv.clientWidth));
      const h = Math.max(2, Math.round(cv.clientHeight));
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      const c = activeCaption(captions, time);
      if (c) drawCaption(ctx, w, h, c.text, style);
    };
    paint();
    void loadCaptionFont().then(paint);
    const ro = new ResizeObserver(paint);
    ro.observe(cv);
    return () => {
      alive = false;
      ro.disconnect();
    };
  }, [captions, style, time]);

  return <canvas ref={ref} className="absolute inset-0 w-full h-full pointer-events-none" aria-label="Subtitle preview" />;
}
