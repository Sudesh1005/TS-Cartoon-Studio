import type { Caption } from "@cartoon/schema";
import { usePlayback } from "../../store/playback";
import { useProject } from "../../store/project";
import { useCaptionsUi } from "../../store/captionsUi";

export const CAPTION_ROW = 30;
const MIN_LEN = 0.2;

export function CaptionGutter({ captions }: { captions: Caption[] }) {
  if (!captions.length) return null;
  return (
    <div>
      <div className="px-2 text-[13px] font-semibold uppercase tracking-wider text-accent-2 flex items-center" style={{ height: 22 }}>Subtitles</div>
      <div className="px-2 flex items-center text-muted" style={{ height: CAPTION_ROW }}>{captions.length} line{captions.length === 1 ? "" : "s"}</div>
    </div>
  );
}

export function CaptionArea({ captions, pps, frame, duration }: { captions: Caption[]; pps: number; frame: number; duration: number }) {
  const selected = useCaptionsUi((s) => s.selected);
  const select = useCaptionsUi((s) => s.select);
  const store = useProject.getState;
  const snap = (t: number) => Math.max(0, Math.round(t / frame) * frame);

  const drag = (e: React.PointerEvent, c: Caption, mode: "move" | "left" | "right") => {
    e.stopPropagation();
    select(c.id);
    usePlayback.getState().seek(c.start);
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    store().beginLive();
    const move = (ev: PointerEvent) => {
      const dt = (ev.clientX - x0) / pps;
      let start = c.start;
      let end = c.end;
      if (mode === "move") {
        start = snap(c.start + dt);
        end = start + (c.end - c.start);
      } else if (mode === "left") start = Math.min(snap(c.start + dt), c.end - MIN_LEN);
      else end = Math.max(snap(c.end + dt), c.start + MIN_LEN);
      store().updateCaption(c.id, { start, end }, { live: true });
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      store().endLive();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  if (!captions.length) return null;
  return (
    <div>
      <div style={{ height: 22 }} className="bg-panel-2/40" />
      <div className="relative border-b border-border/30" style={{ height: CAPTION_ROW }}>
        {captions.map((c) => (
          <div
            key={c.id}
            role="button"
            aria-label={`Subtitle ${c.text}`}
            data-caption={c.id}
            onPointerDown={(e) => drag(e, c, "move")}
            className={`absolute top-0.5 bottom-0.5 rounded overflow-hidden cursor-grab border px-1.5 flex items-center text-xs text-white whitespace-nowrap bg-amber-500/35 ${selected === c.id ? "border-white" : "border-amber-400/60"}`}
            style={{ left: c.start * pps, width: Math.max(8, (c.end - c.start) * pps) }}
            title={c.text}
          >
            <span className="truncate">{c.text}</span>
            {c.end > duration + 0.01 && <div className="absolute inset-y-0 w-px bg-red-400" style={{ left: (duration - c.start) * pps }} title="Past the end of the scene" />}
            <div className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-white/30" onPointerDown={(e) => drag(e, c, "left")} />
            <div className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-white/30" onPointerDown={(e) => drag(e, c, "right")} />
          </div>
        ))}
      </div>
    </div>
  );
}
