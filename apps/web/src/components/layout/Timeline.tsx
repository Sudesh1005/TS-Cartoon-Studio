import { Play, Pause, Square, Repeat, Diamond, Circle } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { Ease, Track } from "@cartoon/schema";
import { formatTimecode } from "../../lib/format";
import { useActiveScene, useProject } from "../../store/project";
import { usePlayback } from "../../store/playback";
import { useEditor } from "../../store/editor";
import { useAssets } from "../../store/assets";
import { keyTransform, keyEps } from "../../lib/animation/edit";
import { evaluateScene } from "../../lib/animation/evaluate";
import { useClipDuration } from "../../lib/animation/hooks";
import { AudioArea, AudioGutter } from "../audio/AudioLanes";
import { CaptionArea, CaptionGutter } from "../captions/CaptionLane";
import { VISEMES } from "../../lib/lipsync/visemes";

const GUTTER = 170; // width of the track-name column
const ROW = 26;
const EASES: Ease[] = ["linear", "ease", "easeIn", "easeOut", "hold"];

function Btn({ children, onClick, active, title }: { children: React.ReactNode; onClick: () => void; active?: boolean; title: string }) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      className={`min-w-9 h-8 px-2 rounded-md text-[13px] font-medium inline-flex items-center justify-center gap-1.5 border ${active ? "bg-accent border-accent text-black" : "bg-panel-2 border-border text-white hover:border-accent hover:bg-accent/25"}`}
    >
      {children}
    </button>
  );
}

function channelLabel(ch: string): string {
  if (ch.startsWith("morph:")) return `Face · ${ch.slice(6)}`;
  if (ch.startsWith("bone:")) return `Bone · ${ch.slice(5)}`;
  if (ch === "viseme") return "Lip sync";
  if (ch.startsWith("cam.")) return `Camera ${ch.slice(4)}`;
  return ch[0]!.toUpperCase() + ch.slice(1);
}

interface Group {
  id: string;
  name: string;
  tracks: Track[];
}

export default function Timeline() {
  const fps = useProject((s) => s.project?.settings.fps ?? 30);
  const scene = useActiveScene();
  const { time, duration, playing, loop, play, pause, stop, seek, toggleLoop } = usePlayback();
  const { autoKey, toggleAutoKey, selectedKey, selectKey, selectedClipId, selectClip, selectedId } = useEditor();
  const models = useAssets((s) => s.models);
  const dur = useClipDuration();
  const [pps, setPps] = useState(80);
  const area = useRef<HTMLDivElement>(null);
  const store = useProject.getState;

  const frame = 1 / fps;
  const snapT = (t: number) => Math.max(0, Math.min(duration, Math.round(t / frame) * frame));
  const timeAt = (clientX: number) => {
    const el = area.current;
    if (!el) return 0;
    return snapT((clientX - el.getBoundingClientRect().left + el.scrollLeft) / pps);
  };

  // Group tracks by object (camera last), keep scene object order.
  const groups = useMemo<Group[]>(() => {
    if (!scene) return [];
    const out: Group[] = [];
    for (const o of scene.objects) {
      const tr = scene.tracks.filter((t) => t.object === o.id);
      const cl = scene.clips.some((c) => c.object === o.id);
      if (tr.length || cl) out.push({ id: o.id, name: o.name, tracks: tr });
    }
    const cam = scene.tracks.filter((t) => t.object === "camera");
    if (cam.length) out.push({ id: "camera", name: "Camera", tracks: cam });
    return out;
  }, [scene]);

  const selObj = scene?.objects.find((o) => o.id === selectedId);
  const selModel = selObj?.kind === "model" ? models.find((m) => m.id === selObj.assetId) : undefined;
  const selTrack = selectedKey && scene?.tracks.find((t) => t.id === selectedKey.trackId);
  const selIndex = selTrack && selectedKey ? selTrack.keys.findIndex((k) => Math.abs(k.t - selectedKey.t) < 1e-6) : -1;
  const selClip = scene?.clips.find((c) => c.id === selectedClipId);

  const step = pps >= 60 ? 1 : pps >= 30 ? 2 : 5;
  const ticks = Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step);
  const width = duration * pps;

  const addKeyAt = (track: Track, t: number) => {
    if (!scene) return;
    const pose = evaluateScene(scene, t, dur);
    const o = pose.objects.get(track.object);
    let v: number[] | undefined;
    if (track.channel === "position" || track.channel === "rotation" || track.channel === "scale") v = o?.[track.channel];
    else if (track.channel === "visible") v = [o?.visible === false ? 0 : 1];
    else if (track.channel.startsWith("morph:")) v = [o?.morphs[track.channel.slice(6)] ?? 0];
    else if (track.channel.startsWith("bone:")) v = o?.bones[track.channel.slice(5)] ?? [0, 0, 0];
    else if (track.channel === "cam.position") v = pose.camera?.position;
    else if (track.channel === "cam.target") v = pose.camera?.target;
    else if (track.channel === "cam.fov") v = pose.camera?.fov !== undefined ? [pose.camera.fov] : undefined;
    v ??= track.keys[track.keys.length - 1]?.v;
    if (v) {
      store().setKey(track.object, track.channel, t, v, {});
      selectKey({ trackId: track.id, t });
    }
  };

  const dragKey = (e: React.PointerEvent, track: Track, index: number) => {
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    selectKey({ trackId: track.id, t: track.keys[index]!.t });
    store().beginLive();
    let idx = index;
    const move = (ev: PointerEvent) => {
      const t = timeAt(ev.clientX);
      store().moveKey(track.id, idx, t, { live: true });
      const tr = store().project?.scenes.find((s) => s.id === store().activeSceneId)?.tracks.find((x) => x.id === track.id);
      const ni = tr ? tr.keys.findIndex((k) => Math.abs(k.t - t) < 1e-6) : -1;
      if (ni >= 0) idx = ni;
      selectKey({ trackId: track.id, t });
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      store().endLive();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  const dragClip = (e: React.PointerEvent, id: string, mode: "move" | "resize") => {
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    selectClip(id);
    const c0 = scene!.clips.find((c) => c.id === id)!;
    const startX = e.clientX;
    store().beginLive();
    const move = (ev: PointerEvent) => {
      const dt = (ev.clientX - startX) / pps;
      if (mode === "move") store().updateClip(id, { start: snapT(Math.max(0, c0.start + dt)) }, { live: true });
      else store().updateClip(id, { length: Math.max(frame, snapT(c0.length + dt)) }, { live: true });
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      store().endLive();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  const addClip = (name: string) => {
    if (!selObj) return;
    const d = selModel?.clipDurations[name] ?? 1;
    const id = crypto.randomUUID();
    store().addClip({ id, object: selObj.id, clip: name, start: snapT(time), length: Math.min(Math.max(d, frame), Math.max(frame, duration - time)), loop: true, speed: 1 });
    selectClip(id);
  };

  const clipRows = scene ? [...new Set(scene.clips.map((c) => c.object))] : [];

  return (
    <section className="h-full flex flex-col bg-panel" aria-label="Timeline">
      <div className="h-12 shrink-0 flex items-center gap-2 px-3 border-b-2 border-border bg-panel-2/40">
        <Btn title={playing ? "Pause (Space)" : "Play (Space)"} onClick={playing ? pause : play}>{playing ? <Pause size={16} /> : <Play size={16} />}</Btn>
        <Btn title="Stop (back to 0)" onClick={stop}><Square size={15} /></Btn>
        <Btn title="Loop" active={loop} onClick={toggleLoop}><Repeat size={16} /></Btn>
        <span className="ml-2 font-mono text-base font-semibold text-accent-2 tabular-nums">{formatTimecode(time, fps)}</span>
        <span className="text-muted">/ {formatTimecode(duration, fps)} · {fps} fps</span>

        <span className="mx-1 h-5 w-px bg-border" />
        <Btn title="Auto-key: edits become keyframes" active={autoKey} onClick={toggleAutoKey}><Circle size={12} fill="currentColor" /> Auto</Btn>
        <Btn
          title="Key position/rotation/scale of the selected object (K)"
          onClick={() => {
            if (!selObj || !scene) return;
            const o = evaluateScene(scene, time, dur).objects.get(selObj.id);
            keyTransform(selObj.id, {
              position: o?.position ?? selObj.position,
              rotation: o?.rotation ?? selObj.rotation,
              scale: o?.scale ?? selObj.scale,
            });
          }}
        >
          <Diamond size={14} fill="currentColor" /> Key
        </Btn>
        {selModel && selModel.animations.length > 0 && (
          <select
            aria-label="Add animation clip"
            className="bg-panel-2 border border-border rounded-md h-8 px-2 text-white"
            value=""
            onChange={(e) => e.target.value && addClip(e.target.value)}
          >
            <option value="">+ Clip…</option>
            {selModel.animations.map((a) => (
              <option key={a} value={a}>{a} ({(selModel.clipDurations[a] ?? 0).toFixed(1)}s)</option>
            ))}
          </select>
        )}

        {selTrack && selIndex >= 0 && (
          <span className="flex items-center gap-1 ml-2 text-xs">
            <span className="text-muted">Key</span>
            <input
              aria-label="Key time"
              type="number"
              step={frame}
              min={0}
              className="w-16 bg-bg border border-border rounded px-1 py-0.5"
              value={Math.round(selTrack.keys[selIndex]!.t * 1000) / 1000}
              onChange={(e) => {
                const n = e.target.valueAsNumber;
                if (Number.isFinite(n)) {
                  store().moveKey(selTrack.id, selIndex, snapT(n));
                  selectKey({ trackId: selTrack.id, t: snapT(n) });
                }
              }}
            />
            <select
              aria-label="Key ease"
              title="How this key moves to the next key"
              className="bg-bg border border-border rounded px-1 py-0.5"
              value={selTrack.keys[selIndex]!.ease}
              onChange={(e) => store().setKeyEase(selTrack.id, selIndex, e.target.value as Ease)}
            >
              {EASES.map((x) => <option key={x}>{x}</option>)}
            </select>
            <Btn title="Delete keyframe (Delete)" onClick={() => { store().deleteKey(selTrack.id, selIndex); selectKey(null); }}>✕</Btn>
          </span>
        )}
        {selClip && (
          <span className="flex items-center gap-1 ml-2 text-xs">
            <span className="text-muted truncate max-w-32">{selClip.clip}</span>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={selClip.loop} onChange={(e) => store().updateClip(selClip.id, { loop: e.target.checked })} /> loop
            </label>
            <span className="text-muted">speed</span>
            <input
              aria-label="Clip speed"
              type="number"
              step="0.1"
              min={0.1}
              className="w-14 bg-bg border border-border rounded px-1 py-0.5"
              value={selClip.speed}
              onChange={(e) => {
                const n = e.target.valueAsNumber;
                if (Number.isFinite(n) && n > 0) store().updateClip(selClip.id, { speed: n }, { key: `${selClip.id}:speed` });
              }}
            />
            <Btn title="Remove clip (Delete)" onClick={() => { store().removeClip(selClip.id); selectClip(null); }}>✕</Btn>
          </span>
        )}

        <label className="ml-auto flex items-center gap-2 text-muted">
          Zoom
          <input type="range" min={20} max={240} value={pps} onChange={(e) => setPps(Number(e.target.value))} className="accent-accent" />
        </label>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="flex min-h-full">
          <div style={{ width: GUTTER }} className="shrink-0 border-r border-border bg-panel sticky left-0 z-10">
            <div className="h-6 border-b border-border" />
            {groups.length === 0 && !scene?.audioTracks.length && !scene?.captions.length && (
              <p className="p-3 text-muted leading-relaxed">
                Select an object, move the playhead, then press the ◆ Key button (or turn on Auto) and move it. Keyframes appear here.
              </p>
            )}
            {groups.map((g) => (
              <div key={g.id}>
                <div className="px-2 text-[13px] font-semibold uppercase tracking-wider text-accent-2 truncate flex items-center" style={{ height: ROW }}>{g.name}</div>
                {g.id !== "camera" && clipRows.includes(g.id) && (
                  <div className="px-3 text-muted truncate flex items-center" style={{ height: ROW }}>Clips</div>
                )}
                {g.tracks.map((t) => (
                  <div key={t.id} className="px-3 truncate flex items-center justify-between group" style={{ height: ROW }}>
                    <span className="truncate">{channelLabel(t.channel)}</span>
                    <button className="opacity-0 group-hover:opacity-100 text-muted hover:text-text" title="Delete track" aria-label="Delete track" onClick={() => store().deleteTrack(t.id)}>✕</button>
                  </div>
                ))}
              </div>
            ))}
            <AudioGutter tracks={scene?.audioTracks ?? []} />
            <CaptionGutter captions={scene?.captions ?? []} />
          </div>

          <div
            ref={area}
            className="relative flex-1 overflow-x-auto"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              seek(timeAt(e.clientX));
              selectKey(null);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1 && e.target === e.currentTarget) seek(timeAt(e.clientX));
            }}
          >
            <div className="relative" style={{ width, minHeight: "100%" }}>
              <div
                className="h-6 relative border-b border-border bg-panel-2 sticky top-0 z-[5]"
                onPointerMove={(e) => e.buttons === 1 && seek(timeAt(e.clientX))}
              >
                {ticks.map((t) => (
                  <div key={t} className="absolute top-0 h-full border-l border-border pl-1 text-xs text-muted" style={{ left: t * pps }}>{t}s</div>
                ))}
              </div>
              {ticks.map((t) => (
                <div key={t} className="absolute top-6 bottom-0 border-l border-border/80 pointer-events-none" style={{ left: t * pps }} />
              ))}

              {groups.map((g) => (
                <div key={g.id}>
                  <div style={{ height: ROW }} className="bg-panel-2/40" />
                  {g.id !== "camera" && clipRows.includes(g.id) && (
                    <div className="relative" style={{ height: ROW }}>
                      {scene!.clips.filter((c) => c.object === g.id).map((c) => (
                        <div
                          key={c.id}
                          title={`${c.clip}${c.loop ? " (loop)" : ""}`}
                          onPointerDown={(e) => dragClip(e, c.id, "move")}
                          className={`absolute top-0.5 bottom-0.5 rounded px-1 text-xs leading-4 truncate cursor-grab ${c.id === selectedClipId ? "bg-accent text-black" : "bg-accent-2/40 text-text"}`}
                          style={{ left: c.start * pps, width: Math.max(8, c.length * pps) }}
                        >
                          {c.clip}
                          <span
                            className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-black/30"
                            onPointerDown={(e) => dragClip(e, c.id, "resize")}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                  {g.tracks.map((tr) => (
                    <div
                      key={tr.id}
                      className="relative border-b border-border/60 odd:bg-white/[0.03]"
                      style={{ height: ROW }}
                      onDoubleClick={(e) => addKeyAt(tr, timeAt(e.clientX))}
                    >
                      {tr.keys.map((k, i) => {
                        const sel = selectedKey?.trackId === tr.id && Math.abs(selectedKey.t - k.t) < keyEps();
                        if (tr.channel === "viseme") {
                          const vz = VISEMES[Math.round(k.v[0] ?? 0)];
                          return (
                            <div
                              key={i}
                              role="button"
                              aria-label={`Keyframe Lip sync at ${k.t.toFixed(2)}s`}
                              title={vz?.label}
                              onPointerDown={(e) => dragKey(e, tr, i)}
                              className={`absolute top-0.5 bottom-0.5 min-w-3 px-1 -ml-1.5 rounded text-xs leading-4 text-center font-bold cursor-pointer ${sel ? "bg-accent text-black" : "bg-accent-2 text-black"}`}
                              style={{ left: k.t * pps, opacity: 0.45 + 0.55 * (k.v[1] ?? 1) }}
                            >
                              {vz?.letter}
                            </div>
                          );
                        }
                        return (
                          <div
                            key={i}
                            role="button"
                            aria-label={`Keyframe ${channelLabel(tr.channel)} at ${k.t.toFixed(2)}s`}
                            onPointerDown={(e) => dragKey(e, tr, i)}
                            className={`absolute top-1/2 w-2.5 h-2.5 -mt-[5px] -ml-[5px] rotate-45 cursor-pointer ${sel ? "bg-accent" : "bg-accent-2"} ${k.ease === "hold" ? "rounded-none" : "rounded-[2px]"}`}
                            style={{ left: k.t * pps }}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              ))}

              {scene && <AudioArea tracks={scene.audioTracks} clips={scene.audioClips} pps={pps} frame={frame} duration={duration} />}
              {scene && <CaptionArea captions={scene.captions} pps={pps} frame={frame} duration={duration} />}

              <div className="absolute top-0 bottom-0 w-px bg-accent pointer-events-none z-[6]" style={{ left: time * pps }}>
                <div className="absolute -left-1.5 top-0 w-3 h-3 bg-accent rounded-b-sm" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
