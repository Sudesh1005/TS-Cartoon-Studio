import { create } from "zustand";

interface PlaybackState {
  time: number; // seconds
  duration: number; // seconds
  playing: boolean;
  loop: boolean;
  play: () => void;
  pause: () => void;
  stop: () => void;
  seek: (t: number) => void;
  setDuration: (d: number) => void;
  toggleLoop: () => void;
  /** Advance by dt seconds. Called from the playback loop only. */
  advance: (dt: number) => void;
}

export const usePlayback = create<PlaybackState>((set, get) => ({
  time: 0,
  duration: 10,
  playing: false,
  loop: false,
  play: () => {
    const { time, duration } = get();
    set({ playing: true, time: time >= duration ? 0 : time });
  },
  pause: () => set({ playing: false }),
  stop: () => set({ playing: false, time: 0 }),
  seek: (t) => set((s) => ({ time: Math.min(s.duration, Math.max(0, t)) })),
  setDuration: (duration) =>
    set((s) => ({ duration, time: Math.min(s.time, duration) })),
  toggleLoop: () => set((s) => ({ loop: !s.loop })),
  advance: (dt) => {
    const { time, duration, loop } = get();
    const next = time + dt;
    if (next < duration) return set({ time: next });
    if (loop) return set({ time: next % duration });
    set({ time: duration, playing: false });
  },
}));
