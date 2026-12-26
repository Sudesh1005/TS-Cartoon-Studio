/** Decoded audio kept in memory, plus waveform peaks. The files themselves live in the project's Audio/ folder. */

let _ctx: AudioContext | null = null;

export function getAudioContext(): AudioContext {
  if (!_ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    _ctx = new C({ latencyHint: "interactive" });
  }
  return _ctx;
}

export const PEAKS_PER_SEC = 100;
const buffers = new Map<string, AudioBuffer>();
const peaks = new Map<string, Float32Array>();

export const getBuffer = (id: string) => buffers.get(id);
export const getPeaks = (id: string) => peaks.get(id);
export const bufferDuration = (id: string) => buffers.get(id)?.duration ?? 0;

export function computePeaks(b: AudioBuffer): Float32Array {
  const n = Math.max(1, Math.ceil(b.duration * PEAKS_PER_SEC));
  const per = b.sampleRate / PEAKS_PER_SEC;
  const out = new Float32Array(n);
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < n; i++) {
      let m = out[i]!;
      const from = Math.floor(i * per);
      const to = Math.min(d.length, Math.floor((i + 1) * per));
      for (let j = from; j < to; j++) {
        const a = Math.abs(d[j]!);
        if (a > m) m = a;
      }
      out[i] = m;
    }
  }
  return out;
}

export function setBuffer(id: string, b: AudioBuffer): void {
  buffers.set(id, b);
  peaks.set(id, computePeaks(b));
}

export function dropBuffer(id: string): void {
  buffers.delete(id);
  peaks.delete(id);
}

export function clearBuffers(): void {
  buffers.clear();
  peaks.clear();
}

/** Decode a file (wav, mp3, ogg, webm, m4a: whatever this browser supports). Throws a readable error. */
export async function decodeFile(file: Blob): Promise<AudioBuffer> {
  const data = await file.arrayBuffer();
  try {
    return await getAudioContext().decodeAudioData(data);
  } catch {
    throw new Error("This browser could not decode that audio file. Try WAV, MP3 or OGG.");
  }
}

/** Draw bars for the part of an asset [offset, offset+length] into a canvas. */
export function drawWave(canvas: HTMLCanvasElement, id: string, offset: number, length: number, color: string): void {
  const p = peaks.get(id);
  const g = canvas.getContext("2d");
  if (!g) return;
  const { width: w, height: h } = canvas;
  g.clearRect(0, 0, w, h);
  if (!p) return;
  g.fillStyle = color;
  const mid = h / 2;
  for (let x = 0; x < w; x++) {
    const t0 = offset + (x / w) * length;
    const t1 = offset + ((x + 1) / w) * length;
    const i0 = Math.floor(t0 * PEAKS_PER_SEC);
    const i1 = Math.max(i0 + 1, Math.ceil(t1 * PEAKS_PER_SEC));
    let m = 0;
    for (let i = i0; i < i1 && i < p.length; i++) if (p[i]! > m) m = p[i]!;
    const bar = Math.max(1, m * h * 0.95);
    g.fillRect(x, mid - bar / 2, 1, bar);
  }
}
