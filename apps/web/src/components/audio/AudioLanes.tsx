import { useEffect, useRef } from "react";
import type { AudioClip, AudioTrack } from "@cartoon/schema";
import { drawWave } from "../../lib/audio/buffers";
import { clampClip } from "../../lib/audio/edit";
import { useEditor } from "../../store/editor";
import { useProject } from "../../store/project";

export const AUDIO_ROW = 34;
const KIND_COLOR = { voice: "#38bdf8", music: "#a78bfa", sfx: "#34d399" } as const;

export function AudioGutter({ tracks }: { tracks: AudioTrack[] }) {
  const update = useProject((s) => s.updateAudioTrack);
  if (!tracks.length) return null;
  return (
    <div>
      <div className="px-2 text-[13px] font-semibold uppercase tracking-wider text-accent-2 flex items-center" style={{ height: 22 }}>Audio</div>
      {tracks.map((t) => (
        <div key={t.id} className="px-2 flex items-center gap-1" style={{ height: AUDIO_ROW }}>
          <span className="w-1.5 h-4 rounded-sm" style={{ background: KIND_COLOR[t.kind] }} />
          <span className="truncate flex-1" title={t.name}>{t.name}</span>
          <button
            title="Mute"
            aria-label={`Mute ${t.name}`}
            onClick={() => update(t.id, { mute: !t.mute })}
            className={`w-5 h-5 text-xs rounded ${t.mute ? "bg-red-500/80 text-white" : "bg-panel-2 border border-border hover:border-accent hover:bg-accent/25"}`}
          >M</button>
          <button
            title="Solo"
            aria-label={`Solo ${t.name}`}
            onClick={() => update(t.id, { solo: !t.solo })}
            className={`w-5 h-5 text-xs rounded ${t.solo ? "bg-accent text-black" : "bg-panel-2 border border-border hover:border-accent hover:bg-accent/25"}`}
          >S</button>
        </div>
      ))}
    </div>
  );
}

function Wave({ clip, width, color }: { clip: AudioClip; width: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = Math.max(2, Math.min(4096, Math.round(width)));
  useEffect(() => {
    if (ref.current) drawWave(ref.current, clip.asset, clip.offset, clip.length, color);
  }, [clip.asset, clip.offset, clip.length, w, color]);
  return <canvas ref={ref} width={w} height={AUDIO_ROW - 6} className="absolute inset-0 w-full h-full pointer-events-none" />;
}

interface AreaProps {
  tracks: AudioTrack[];
  clips: AudioClip[];
  pps: number;
  frame: number;
  duration: number;
}

export function AudioArea({ tracks, clips, pps, frame, duration }: AreaProps) {
  const selected = useEditor((s) => s.selectedAudio);
  const selectAudio = useEditor((s) => s.selectAudio);
  const store = useProject.getState;
  const snap = (t: number) => Math.max(0, Math.round(t / frame) * frame);

  const drag = (e: React.PointerEvent, c: AudioClip, mode: "move" | "left" | "right") => {
    e.stopPropagation();
    selectAudio(c.id, e.shiftKey);
    if (e.shiftKey) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    store().beginLive();
    const move = (ev: PointerEvent) => {
      const dt = (ev.clientX - x0) / pps;
      let patch: Partial<AudioClip>;
      if (mode === "move") patch = { start: snap(c.start + dt) };
      else if (mode === "left") {
        // Trim the head: the clip's right edge stays put, the file offset moves with it.
        const ns = Math.min(snap(c.start + dt), c.start + c.length - 0.05);
        const delta = Math.max(ns - c.start, -c.offset);
        patch = { start: c.start + delta, offset: c.offset + delta, length: c.length - delta };
      } else patch = { length: snap(c.start + c.length + dt) - c.start };
      store().updateAudioClip(c.id, clampClip(c, patch), { live: true });
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      store().endLive();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  if (!tracks.length) return null;
  return (
    <div>
      <div style={{ height: 22 }} className="bg-panel-2/40" />
      {tracks.map((t) => (
        <div key={t.id} className="relative border-b border-border/30" style={{ height: AUDIO_ROW }}>
          {clips.filter((c) => c.track === t.id).map((c) => {
            const color = KIND_COLOR[t.kind];
            const w = Math.max(6, c.length * pps);
            const sel = selected.includes(c.id);
            return (
              <div
                key={c.id}
                role="button"
                aria-label={`Audio clip ${c.id}`}
                data-clip={c.id}
                onPointerDown={(e) => drag(e, c, "move")}
                className={`absolute top-0.5 bottom-0.5 rounded overflow-hidden cursor-grab border ${sel ? "border-white" : "border-transparent"}`}
                style={{ left: c.start * pps, width: w, background: color + "33", opacity: t.mute ? 0.4 : 1 }}
              >
                <Wave clip={c} width={w} color={color} />
                {(c.fadeIn > 0 || c.fadeOut > 0) && (
                  <svg className="absolute inset-0 w-full h-full pointer-events-none" preserveAspectRatio="none" viewBox="0 0 100 100">
                    {c.fadeIn > 0 && <polygon points={`0,0 ${(c.fadeIn / c.length) * 100},0 0,100`} fill="rgba(0,0,0,.45)" />}
                    {c.fadeOut > 0 && <polygon points={`100,0 ${100 - (c.fadeOut / c.length) * 100},0 100,100`} fill="rgba(0,0,0,.45)" />}
                  </svg>
                )}
                {c.start + c.length > duration + 0.01 && <div className="absolute inset-y-0 w-px bg-red-400" style={{ left: (duration - c.start) * pps }} title="Past the end of the scene" />}
                <div className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-white/30" onPointerDown={(e) => drag(e, c, "left")} />
                <div className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-white/30" onPointerDown={(e) => drag(e, c, "right")} />
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
