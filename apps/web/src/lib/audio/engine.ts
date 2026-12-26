import { usePlayback } from "../../store/playback";
import { useProject } from "../../store/project";
import { getAudioContext, getBuffer } from "./buffers";
import { scheduleScene } from "./mix";

/**
 * Live audio playback, slaved to the playhead store. While playing, the audio clock is the
 * master: the animation playhead follows it (see animation/clock.ts), so voice and picture
 * cannot drift apart.
 */
let master: GainNode | null = null;
let stopAll: (() => void) | null = null;
let c0 = 0; // ctx time when playback (re)started
let t0 = 0; // timeline time at that moment
let started = false;
let starting = 0;

/** Playhead according to the audio clock, or null when the engine is not running. */
export function audioPlayhead(): number | null {
  // With nothing to hear there is nothing to stay in sync with: the animation runs on wall time.
  if (!started || !scene()?.audioClips.length) return null;
  return t0 + (getAudioContext().currentTime - c0);
}

function scene() {
  const { project, activeSceneId } = useProject.getState();
  return project?.scenes.find((s) => s.id === activeSceneId);
}

function halt() {
  stopAll?.();
  stopAll = null;
  started = false;
  starting++;
}

function begin(from: number) {
  const sc = scene();
  const ctx = getAudioContext();
  stopAll?.();
  stopAll = null;
  const ticket = ++starting;
  void ctx.resume().then(() => {
    if (ticket !== starting || !usePlayback.getState().playing) return;
    if (!master) {
      master = ctx.createGain();
      master.connect(ctx.destination);
    }
    // The picture kept running on wall time while the audio device woke up: start the sound where the picture is now.
    const now = usePlayback.getState().time;
    c0 = ctx.currentTime + 0.05; // tiny lead-in so scheduling is never late
    t0 = now;
    stopAll = sc ? scheduleScene(ctx, master, sc, getBuffer, now, c0) : null;
    started = true;
  });
  started = false;
}

let wired = false;
export function wireAudioEngine(): void {
  if (wired) return;
  wired = true;

  usePlayback.subscribe((s, prev) => {
    if (s.playing && !prev.playing) begin(s.time);
    else if (!s.playing && prev.playing) halt();
    else if (s.playing && started) {
      // The playhead was moved (scrub, loop) rather than advanced by the clock: restart audio there.
      const exp = audioPlayhead();
      if (exp !== null && Math.abs(s.time - exp) > 0.25) begin(s.time);
    }
  });

  // Editing clips or tracks while playing: reschedule from the playhead.
  let last = scene();
  useProject.subscribe(() => {
    const sc = scene();
    const pb = usePlayback.getState();
    const changed = sc?.id !== last?.id || sc?.audioClips !== last?.audioClips || sc?.audioTracks !== last?.audioTracks;
    last = sc;
    if (changed && pb.playing && started) begin(audioPlayhead() ?? pb.time);
  });
}
