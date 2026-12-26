import { useEffect } from "react";
import { usePlayback } from "../../store/playback";
import { audioPlayhead, wireAudioEngine } from "../audio/engine";
import { useProject } from "../../store/project";

/** Advances the playhead with real elapsed time while playing, and resets it when the scene changes. */
export function usePlaybackClock(): void {
  useEffect(() => wireAudioEngine(), []);
  const playing = usePlayback((s) => s.playing);
  const advance = usePlayback((s) => s.advance);
  const sceneId = useProject((s) => s.activeSceneId);
  const duration = useProject((s) => s.project?.scenes.find((x) => x.id === s.activeSceneId)?.duration);

  useEffect(() => {
    usePlayback.getState().stop();
  }, [sceneId]);

  useEffect(() => {
    if (duration) usePlayback.getState().setDuration(duration);
  }, [duration, sceneId]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // While audio plays it is the master clock, so picture follows sound. Otherwise wall time.
      const a = audioPlayhead();
      if (a !== null) advance(Math.max(0, a - usePlayback.getState().time));
      else advance(Math.min((now - last) / 1000, 0.1)); // cap: a stalled tab must not jump ahead
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, advance]);
}
