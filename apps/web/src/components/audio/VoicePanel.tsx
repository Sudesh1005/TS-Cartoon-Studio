import { useEffect, useMemo, useRef, useState } from "react";
import { formatTimecode } from "../../lib/format";
import { getAudioContext, getBuffer } from "../../lib/audio/buffers";
import { activeScene, addTrack, ensureTrack, exportSceneAudio, mergeClips, placeAsset, sceneToFitAudio, splitClip, type ExportFormat } from "../../lib/audio/edit";
import { micErrorMessage, Recorder, requestMics, type MicDevice } from "../../lib/audio/recorder";
import { importAudioFiles, removeAudioAsset, saveRecording } from "../../lib/projectIO";
import { useEditor } from "../../store/editor";
import { usePlayback } from "../../store/playback";
import { useActiveScene, useProject } from "../../store/project";
import { useWorkspace } from "../../store/workspace";

const field = "bg-bg border border-border rounded px-2 py-1 text-text focus:outline-none focus:border-accent";
const btn = "px-2 py-1 rounded bg-panel-2 border border-border hover:border-accent hover:bg-accent/25 text-xs disabled:opacity-40";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border px-3 py-2">
      <h3 className="py-1 border-l-[3px] border-accent pl-2 text-[13px] font-semibold uppercase tracking-wider text-white">{title}</h3>
      {children}
    </section>
  );
}

/* ---------------- recording ---------------- */

function RecordSection() {
  const [mics, setMics] = useState<MicDevice[]>([]);
  const [micId, setMicId] = useState("");
  const [cleanup, setCleanup] = useState(false);
  const [playWhile, setPlayWhile] = useState(true);
  const [rec, setRec] = useState<Recorder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const startAt = useRef(0);
  const takes = useRef(0);
  const fps = useProject((s) => s.project?.settings.fps ?? 30);

  const loadMics = async () => {
    setError(null);
    try {
      const list = await requestMics();
      setMics(list);
      if (!micId && list[0]) setMicId(list[0].id);
    } catch (e) {
      setError(micErrorMessage(e));
    }
  };

  // Live meter + waveform while recording.
  useEffect(() => {
    if (!rec) return;
    let raf = 0;
    const draw = () => {
      setTick((n) => n + 1);
      const c = canvas.current;
      const g = c?.getContext("2d");
      if (c && g) {
        g.clearRect(0, 0, c.width, c.height);
        g.fillStyle = rec.isPaused ? "#64748b" : "#f87171";
        const h = rec.history;
        const slot = c.width / 400;
        for (let i = 0; i < h.length; i++) {
          const bar = Math.max(1, Math.min(1, h[i]!) * c.height);
          g.fillRect(c.width - (h.length - i) * slot, (c.height - bar) / 2, Math.max(1, slot - 0.5), bar);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [rec]);

  // Do not leave the mic open if the panel goes away.
  useEffect(() => () => rec?.cancel(), [rec]);

  const start = async () => {
    setError(null);
    try {
      const r = await Recorder.start(micId || undefined, cleanup);
      if (!mics.length) void requestMics().then(setMics).catch(() => undefined);
      startAt.current = usePlayback.getState().time;
      setRec(r);
      if (playWhile) usePlayback.getState().play();
    } catch (e) {
      setError(micErrorMessage(e));
    }
  };

  const togglePause = () => {
    if (!rec) return;
    if (rec.isPaused) {
      rec.resume();
      if (playWhile) usePlayback.getState().play();
    } else {
      rec.pause();
      usePlayback.getState().pause();
    }
    setTick((n) => n + 1);
  };

  const stop = async () => {
    if (!rec) return;
    usePlayback.getState().pause();
    const { samples, sampleRate } = rec.stop();
    setRec(null);
    if (samples.length < sampleRate * 0.1) {
      setError("That recording was empty. Check the microphone and the level meter, then try again.");
      return;
    }
    takes.current += 1;
    const asset = await saveRecording(samples, sampleRate, `Voice take ${Date.now().toString(36)}`);
    if (!asset) return;
    const clip = placeAsset(asset, ensureTrack("voice"), startAt.current);
    if (clip) useEditor.getState().selectAudio(clip);
    usePlayback.getState().seek(startAt.current);
  };

  const cancel = () => {
    rec?.cancel();
    usePlayback.getState().pause();
    setRec(null);
  };

  const level = rec?.level ?? 0;
  return (
    <Section title="Record voice-over">
      <div className="space-y-2">
        <div className="flex gap-1">
          <select aria-label="Microphone" className={`${field} flex-1 min-w-0`} value={micId} onChange={(e) => setMicId(e.target.value)} disabled={!!rec}>
            {mics.length === 0 && <option value="">Default microphone</option>}
            {mics.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          <button className={btn} onClick={() => void loadMics()} disabled={!!rec} title="Ask for microphone permission and list devices">Find mics</button>
        </div>
        <label className="flex items-center gap-2 text-muted">
          <input type="checkbox" checked={playWhile} onChange={(e) => setPlayWhile(e.target.checked)} disabled={!!rec} />
          Play the animation while recording (use headphones)
        </label>
        <label className="flex items-center gap-2 text-muted">
          <input type="checkbox" checked={cleanup} onChange={(e) => setCleanup(e.target.checked)} disabled={!!rec} />
          Echo cancellation and noise suppression
        </label>

        <div className="h-3 rounded bg-bg border border-border overflow-hidden" aria-label="Input level">
          <div className="h-full transition-[width] duration-75" style={{ width: `${Math.min(100, level * 140)}%`, background: level > 0.9 ? "#ef4444" : "#22c55e" }} />
        </div>
        <canvas ref={canvas} width={400} height={44} className="w-full h-11 rounded bg-bg border border-border" />

        <div className="flex items-center gap-1">
          {!rec ? (
            <button className="px-3 py-1.5 rounded bg-red-500 text-white font-medium hover:bg-red-400" onClick={() => void start()}>● Record</button>
          ) : (
            <>
              <button className={btn} onClick={togglePause}>{rec.isPaused ? "▶ Resume" : "❚❚ Pause"}</button>
              <button className="px-3 py-1.5 rounded bg-accent text-black font-medium" onClick={() => void stop()}>■ Stop &amp; save</button>
              <button className={btn} onClick={cancel}>Discard</button>
            </>
          )}
          <span className="ml-auto font-mono tabular-nums text-accent-2" aria-label="Recording time">{formatTimecode(rec?.seconds ?? 0, fps)}</span>
        </div>
        <p className="text-muted leading-relaxed">
          The take is saved as a WAV in the project's Audio folder and placed on a Voice track at the playhead
          ({formatTimecode(startAt.current, fps)} when recording started).
        </p>
        {error && <p role="alert" className="text-red-400 whitespace-pre-wrap">{error}</p>}
      </div>
    </Section>
  );
}

/* ---------------- audio library ---------------- */

function LibrarySection() {
  // Select the stable array, filter afterwards (a selector that returns a new array every time loops forever).
  const all = useProject((s) => s.project?.assets);
  const assets = useMemo(() => (all ?? []).filter((x) => x.kind === "audio"), [all]);
  const file = useRef<HTMLInputElement>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const src = useRef<AudioBufferSourceNode | null>(null);
  const fps = useProject((s) => s.project?.settings.fps ?? 30);

  const stopPreview = () => {
    try {
      src.current?.stop();
    } catch {
      /* ended */
    }
    src.current = null;
    setPlaying(null);
  };
  useEffect(() => stopPreview, []);

  const preview = async (id: string) => {
    if (playing === id) return stopPreview();
    stopPreview();
    const b = getBuffer(id);
    if (!b) return;
    const ctx = getAudioContext();
    await ctx.resume();
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.connect(ctx.destination);
    s.onended = () => {
      if (src.current === s) {
        src.current = null;
        setPlaying(null);
      }
    };
    s.start();
    src.current = s;
    setPlaying(id);
  };

  const add = (id: string, kind: "voice" | "music" | "sfx") => {
    const clip = placeAsset(id, ensureTrack(kind), usePlayback.getState().time);
    if (clip) useEditor.getState().selectAudio(clip);
  };

  return (
    <Section title="Audio files">
      <input
        ref={file}
        type="file"
        multiple
        accept="audio/*,.wav,.mp3,.ogg,.m4a,.webm,.flac"
        className="hidden"
        aria-label="Import audio files"
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) await importAudioFiles(files);
        }}
      />
      <button className={btn} onClick={() => file.current?.click()}>Import audio (music, effects, voice)</button>
      {assets.length === 0 ? (
        <p className="mt-2 text-muted leading-relaxed">No audio yet. Record a voice-over above, or import a file. Use music and sound effects with a CC0 or CC-BY license only.</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {assets.map((a) => (
            <li key={a.id} className="rounded border border-border bg-bg/40 p-1.5">
              <div className="flex items-center gap-1">
                <button className={btn} onClick={() => void preview(a.id)} aria-label={`Preview ${a.path}`}>{playing === a.id ? "■" : "▶"}</button>
                <span className="truncate flex-1" title={a.path}>{a.path.split("/").pop()}</span>
                <span className="text-muted tabular-nums">{formatTimecode(a.duration ?? 0, fps)}</span>
                <button className={btn} title="Remove file from project" aria-label={`Remove ${a.path}`} onClick={() => void removeAudioAsset(a.id)}>✕</button>
              </div>
              <div className="mt-1 flex items-center gap-1 text-muted">
                Add at playhead:
                <button className={btn} onClick={() => add(a.id, "voice")}>Voice</button>
                <button className={btn} onClick={() => add(a.id, "music")}>Music</button>
                <button className={btn} onClick={() => add(a.id, "sfx")}>SFX</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/* ---------------- tracks ---------------- */

function TracksSection() {
  const scene = useActiveScene();
  const update = useProject((s) => s.updateAudioTrack);
  const remove = useProject((s) => s.removeAudioTrack);
  return (
    <Section title="Tracks">
      <div className="flex gap-1 mb-2">
        <button className={btn} onClick={() => addTrack("voice")}>+ Voice</button>
        <button className={btn} onClick={() => addTrack("music")}>+ Music</button>
        <button className={btn} onClick={() => addTrack("sfx")}>+ SFX</button>
      </div>
      {!scene?.audioTracks.length && <p className="text-muted">Tracks appear when you record or add audio.</p>}
      <ul className="space-y-2">
        {scene?.audioTracks.map((t) => (
          <li key={t.id}>
            <div className="flex items-center gap-1">
              <input
                className={`${field} flex-1 min-w-0`}
                aria-label="Track name"
                defaultValue={t.name}
                key={t.id + t.name}
                onBlur={(e) => e.target.value.trim() && update(t.id, { name: e.target.value.trim() })}
              />
              <span className="text-xs uppercase text-muted w-9 text-center">{t.kind}</span>
              <button className={btn} title="Delete track and its clips" aria-label={`Delete ${t.name}`} onClick={() => remove(t.id)}>✕</button>
            </div>
            <label className="flex items-center gap-2 text-muted">
              Volume
              <input
                type="range"
                min={0}
                max={2}
                step={0.01}
                value={t.volume}
                aria-label={`${t.name} volume`}
                className="flex-1 accent-accent"
                onChange={(e) => update(t.id, { volume: Number(e.target.value) }, { key: `${t.id}:vol` })}
              />
              <span className="w-10 text-right tabular-nums">{Math.round(t.volume * 100)}%</span>
            </label>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/* ---------------- selected clip ---------------- */

function ClipSection() {
  const scene = useActiveScene();
  const selected = useEditor((s) => s.selectedAudio);
  const select = useEditor((s) => s.selectAudio);
  const update = useProject((s) => s.updateAudioClip);
  const remove = useProject((s) => s.removeAudioClips);
  const [busy, setBusy] = useState(false);
  const fps = useProject((s) => s.project?.settings.fps ?? 30);
  const clips = scene?.audioClips.filter((c) => selected.includes(c.id)) ?? [];
  const c = clips.length === 1 ? clips[0] : undefined;

  return (
    <Section title="Selected clip">
      {clips.length === 0 ? (
        <p className="text-muted leading-relaxed">Click a clip on the timeline. Drag it to move, drag its edges to trim. Shift+click selects several.</p>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1">
            <button className={btn} disabled={!c} onClick={() => c && splitClip(c.id, usePlayback.getState().time, 1 / fps)} title="Cut at the playhead (S)">Split at playhead</button>
            <button
              className={btn}
              disabled={clips.length < 2 || busy}
              onClick={async () => {
                setBusy(true);
                const id = await mergeClips(selected);
                setBusy(false);
                if (id) select(id);
              }}
              title="Mix the selected clips into one new file"
            >
              {busy ? "Merging…" : `Merge ${clips.length > 1 ? clips.length : ""}`}
            </button>
            <button className={btn} onClick={() => { remove(selected); select(null); }}>Delete</button>
          </div>
          {c && (
            <>
              <label className="flex items-center gap-2 text-muted">
                Volume
                <input type="range" min={0} max={2} step={0.01} aria-label="Clip volume" value={c.volume} className="flex-1 accent-accent" onChange={(e) => update(c.id, { volume: Number(e.target.value) }, { key: `${c.id}:vol` })} />
                <span className="w-10 text-right tabular-nums">{Math.round(c.volume * 100)}%</span>
              </label>
              {(["fadeIn", "fadeOut"] as const).map((k) => (
                <label key={k} className="flex items-center gap-2 text-muted">
                  <span className="w-16">{k === "fadeIn" ? "Fade in" : "Fade out"}</span>
                  <input
                    type="number"
                    min={0}
                    max={c.length}
                    step={0.1}
                    aria-label={k === "fadeIn" ? "Fade in seconds" : "Fade out seconds"}
                    className={`${field} w-20`}
                    value={Math.round(c[k] * 100) / 100}
                    onChange={(e) => {
                      const n = e.target.valueAsNumber;
                      if (Number.isFinite(n) && n >= 0) update(c.id, { [k]: Math.min(n, c.length) }, { key: `${c.id}:${k}` });
                    }}
                  />
                  s
                </label>
              ))}
              <label className="flex items-center gap-2 text-muted">
                <span className="w-16">Track</span>
                <select className={`${field} flex-1`} aria-label="Clip track" value={c.track} onChange={(e) => update(c.id, { track: e.target.value })}>
                  {scene?.audioTracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              <div className="text-muted tabular-nums">
                {formatTimecode(c.start, fps)} → {formatTimecode(c.start + c.length, fps)} · {c.length.toFixed(2)}s
              </div>
            </>
          )}
        </div>
      )}
    </Section>
  );
}

/* ---------------- export ---------------- */

function ExportSection() {
  const scene = useActiveScene();
  const [status, setStatus] = useState("");
  const { notice } = useWorkspace();
  const go = (f: ExportFormat) => void exportSceneAudio(f, setStatus);
  const end = scene ? scene.audioClips.reduce((m, c) => Math.max(m, c.start + c.length), 0) : 0;
  return (
    <Section title="Scene audio">
      {scene && end > scene.duration + 0.01 && (
        <div className="mb-2 rounded border border-yellow-500/40 bg-yellow-500/10 p-2 text-yellow-200">
          Audio runs {(end - scene.duration).toFixed(1)}s past the end of the scene ({scene.duration}s).
          <button className={`${btn} ml-2`} onClick={sceneToFitAudio}>Fit scene to audio</button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-muted">Export mix:</span>
        {(["wav", "mp3", "webm"] as const).map((f) => (
          <button key={f} className={btn} disabled={!!status || !scene?.audioClips.length} onClick={() => go(f)}>{f.toUpperCase()}</button>
        ))}
      </div>
      {status && <p className="mt-1 text-accent-2">{status}</p>}
      {notice?.startsWith("Saved Exports") && <p className="mt-1 text-muted break-words">{notice}</p>}
    </Section>
  );
}

export default function VoicePanel() {
  return (
    <aside className="h-full overflow-y-auto bg-panel" aria-label="Voice studio">
      <RecordSection />
      <ClipSection />
      <LibrarySection />
      <TracksSection />
      <ExportSection />
    </aside>
  );
}

export { activeScene };
