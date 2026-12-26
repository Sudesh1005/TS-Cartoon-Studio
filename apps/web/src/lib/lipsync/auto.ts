import { VISEMES } from "./visemes";

/**
 * A starting point for lip sync from a recording: when the voice is loud the mouth opens, when it is
 * quiet it closes. The shape is picked from how loud and how "hissy" each moment is. It is NOT speech
 * recognition (no AI): expect to fix some shapes by hand. Timing is usually the hard part, and that is
 * what this gets right.
 */
export interface SuggestedKey {
  t: number;
  viseme: number;
  amount: number;
}

const V = Object.fromEntries(VISEMES.map((v) => [v.key, v.id])) as Record<string, number>;

export function suggestVisemes(
  buf: AudioBuffer,
  /** Seconds into the file where to start, and how many seconds to analyse. */
  offset: number,
  length: number,
  /** Timeline time of `offset`. */
  startTime: number,
  sensitivity = 0.5,
): SuggestedKey[] {
  const sr = buf.sampleRate;
  const hop = Math.round(sr * 0.02);
  const win = hop * 2;
  const ch = buf.numberOfChannels;
  const from = Math.max(0, Math.floor(offset * sr));
  const to = Math.min(buf.length, Math.floor((offset + length) * sr));
  const n = Math.max(0, Math.floor((to - from - win) / hop));
  if (n < 3) return [];

  const rms = new Float32Array(n);
  const zcr = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let e = 0;
    let z = 0;
    let prev = 0;
    for (let c = 0; c < ch; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < win; i++) {
        const x = d[from + f * hop + i]!;
        e += x * x;
        if (i > 0 && (x >= 0) !== (prev >= 0)) z++;
        prev = x;
      }
    }
    rms[f] = Math.sqrt(e / (win * ch));
    zcr[f] = z / (win * ch);
  }

  const sorted = [...rms].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(n * 0.95)] || 1e-6;
  const floor = sorted[Math.floor(n * 0.1)] || 0;
  // Higher sensitivity = mouth moves for quieter sounds.
  const gate = Math.max(0.004, floor * 1.5, p95 * (0.3 - sensitivity * 0.24));

  const shape = (f: number): number => {
    const open = Math.min(1, rms[f]! / p95);
    const z = zcr[f]!;
    if (z > 0.22) return V.I!;
    if (open > 0.7) return V.A!;
    if (open > 0.42) return z < 0.07 ? V.O! : V.E!;
    return z < 0.06 ? V.U! : V.E!;
  };

  // frame -> viseme (0 = rest), then smooth: no single-frame flicker.
  const raw = Array.from({ length: n }, (_, f) => (rms[f]! >= gate ? shape(f) : 0));
  const sm = raw.map((v, f) => {
    const a = raw[f - 1] ?? v;
    const b = raw[f + 1] ?? v;
    return a === b ? a : v;
  });

  const out: SuggestedKey[] = [];
  let last = -1;
  let lastT = -1;
  for (let f = 0; f < n; f++) {
    const t = startTime + (f * hop) / sr;
    const id = sm[f]!;
    const amount = id === 0 ? 1 : Math.max(0.35, Math.min(1, rms[f]! / p95));
    const startsSpeech = id !== 0 && last === 0;
    // keep keys at least 60 ms apart so the mouth is readable at 24-30 fps
    if (id === last && !(id !== 0 && Math.abs(amount - (out[out.length - 1]?.amount ?? 0)) > 0.3 && t - lastT > 0.1)) continue;
    if (t - lastT < 0.06 && lastT >= 0 && !startsSpeech) continue;
    out.push({ t, viseme: id, amount });
    last = id;
    lastT = t;
  }
  if (out.length && out[out.length - 1]!.viseme !== 0) out.push({ t: startTime + length, viseme: 0, amount: 1 });
  return out;
}
