import { useRef, useState } from "react";
import type { CaptionStyle } from "@cartoon/schema";
import { formatTimecode } from "../../lib/format";
import { parseSrt, spreadLines } from "../../lib/captions";
import { usePlayback } from "../../store/playback";
import { useActiveScene, useProject } from "../../store/project";
import { useCaptionsUi } from "../../store/captionsUi";
import { Color, Group, Slider, btn, field } from "../scene/ScenePanel";

const round = (n: number) => Math.round(n * 100) / 100;

export default function CaptionsPanel() {
  const scene = useActiveScene();
  const style = useProject((s) => s.project?.settings.captions);
  const store = useProject.getState;
  const time = usePlayback((s) => s.time);
  const selected = useCaptionsUi((s) => s.selected);
  const select = useCaptionsUi((s) => s.select);
  const [script, setScript] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!scene || !style) return <div className="p-3 text-muted">Open a project first.</div>;
  const captions = scene.captions;
  const setStyle = (patch: Partial<CaptionStyle>) => store().updateSettings({ captions: { ...style, ...patch } });

  /** Voice-over range if any voice clips exist, else the whole scene. */
  const audioRange = () => {
    const clips = scene.audioClips;
    if (!clips.length) return { from: 0, duration: scene.duration };
    const from = Math.min(...clips.map((c) => c.start));
    const to = Math.max(...clips.map((c) => c.start + c.length));
    return { from, duration: Math.max(0.5, to - from) };
  };

  const spread = (useVoice: boolean) => {
    const r = useVoice ? audioRange() : { from: 0, duration: scene.duration };
    const list = spreadLines(script, r.from, r.duration);
    if (!list.length) return setNote("Type or paste the script first (one subtitle per line).");
    const ids = store().addCaptions(list);
    select(ids[0] ?? null);
    setScript("");
    setNote(`${list.length} subtitle${list.length === 1 ? "" : "s"} added over ${round(r.duration)} s. Drag them on the timeline to fix timing.`);
  };

  const addAtPlayhead = () => {
    const start = Math.min(time, Math.max(0, scene.duration - 0.5));
    const [id] = store().addCaptions([{ start, end: Math.min(scene.duration, start + 2), text: "New subtitle" }]);
    select(id ?? null);
  };

  const importSrt = async (file: File) => {
    try {
      const list = parseSrt(await file.text())
        .filter((c) => c.start < scene.duration)
        .map((c) => ({ ...c, end: Math.min(c.end, scene.duration) }));
      if (!list.length) return setNote("No subtitles found in that file (or all are after the end of this scene).");
      store().addCaptions(list);
      setNote(`Imported ${list.length} subtitle${list.length === 1 ? "" : "s"} from ${file.name}.`);
    } catch (e) {
      setNote(`Could not read that file: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-panel text-sm">
      <Group title="Subtitles">
        <p className="text-muted text-xs">Tamil or English text burned into the video. Shown for the active scene only.</p>
        <textarea
          value={script}
          onChange={(e) => setScript(e.target.value)}
          placeholder={"Type the script, one subtitle per line.\nநில கிணத்துக்குள்ள விழுந்துடுச்சு!"}
          rows={5}
          className={`${field} w-full resize-y`}
          aria-label="Subtitle script"
        />
        <div className="flex flex-wrap gap-1.5">
          <button className={btn} onClick={() => spread(false)}>Spread over scene</button>
          <button className={btn} onClick={() => spread(true)} disabled={!scene.audioClips.length} title="Uses the time range of the voice clips">Spread over voice-over</button>
          <button className={btn} onClick={addAtPlayhead}>+ At playhead</button>
          <button className={btn} onClick={() => fileRef.current?.click()}>Import .srt</button>
          <input ref={fileRef} type="file" accept=".srt" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importSrt(f); }} />
        </div>
        {note && <p className="text-xs text-accent-2" role="status">{note}</p>}
      </Group>

      <Group title={`Lines in this scene (${captions.length})`}>
        {captions.length === 0 && <p className="text-muted text-xs">No subtitles yet. Add some above.</p>}
        {captions.map((c) => (
          <div key={c.id} data-caption-row={c.id} className={`rounded border p-1.5 space-y-1 ${selected === c.id ? "border-accent bg-accent/10" : "border-border"}`} onClick={() => select(c.id)}>
            <textarea
              value={c.text}
              rows={2}
              onChange={(e) => store().updateCaption(c.id, { text: e.target.value || " " }, { key: `cap-text-${c.id}` })}
              className={`${field} w-full resize-y`}
              aria-label="Subtitle text"
            />
            <div className="flex items-center gap-1.5 flex-wrap">
              <label className="flex items-center gap-1 text-muted text-xs">Start
                <input type="number" step={0.1} min={0} value={round(c.start)} onChange={(e) => { const v = Math.max(0, Number(e.target.value)); if (Number.isFinite(v)) store().updateCaption(c.id, { start: v, end: Math.max(c.end, v + 0.2) }, { key: `cap-s-${c.id}` }); }} className={`${field} w-16`} />
              </label>
              <label className="flex items-center gap-1 text-muted text-xs">End
                <input type="number" step={0.1} min={0.2} value={round(c.end)} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) store().updateCaption(c.id, { end: Math.max(c.start + 0.2, v) }, { key: `cap-e-${c.id}` }); }} className={`${field} w-16`} />
              </label>
              <span className="text-muted text-xs tabular-nums">{formatTimecode(c.start, 30)}</span>
              <button className={btn} onClick={(e) => { e.stopPropagation(); usePlayback.getState().seek(c.start); }} title="Jump to this subtitle">Go</button>
              <button className={`${btn} ml-auto`} onClick={(e) => { e.stopPropagation(); store().removeCaptions([c.id]); if (selected === c.id) select(null); }}>Delete</button>
            </div>
            {c.end > scene.duration + 0.01 && <p className="text-xs text-red-300">Ends after the scene ({round(scene.duration)} s). The rest will not show.</p>}
          </div>
        ))}
        {captions.length > 0 && (
          <button className={btn} onClick={() => { if (window.confirm(`Delete all ${captions.length} subtitles in this scene?`)) { store().removeCaptions(captions.map((c) => c.id)); select(null); } }}>Delete all in this scene</button>
        )}
      </Group>

      <Group title="Look (whole project)">
        <Slider label="Size" value={style.size} min={2} max={12} step={0.1} unit="%" onChange={(v) => setStyle({ size: v })} />
        <Slider label="Position" value={style.position} min={10} max={95} step={1} unit="%" onChange={(v) => setStyle({ position: v })} />
        <Color label="Text color" value={style.color} onChange={(v) => setStyle({ color: v })} />
        <Color label="Outline color" value={style.outlineColor} onChange={(v) => setStyle({ outlineColor: v })} />
        <Slider label="Outline" value={style.outlineWidth} min={0} max={0.4} step={0.01} onChange={(v) => setStyle({ outlineWidth: v })} />
        <Slider label="Background" value={style.backgroundOpacity} min={0} max={1} step={0.05} onChange={(v) => setStyle({ backgroundOpacity: v })} />
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={style.bold} onChange={(e) => setStyle({ bold: e.target.checked })} className="accent-accent" />
          <span>Bold</span>
        </label>
        <p className="text-muted text-xs">Position is measured from the top of the frame. About 76% puts it lower-middle like most Shorts.</p>
      </Group>
    </div>
  );
}
