/** 16-bit PCM WAV encoder. channels: one Float32Array per channel, all the same length. */
export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  const n = channels[0]?.length ?? 0;
  const ch = channels.length;
  const bytes = n * ch * 2;
  const buf = new ArrayBuffer(44 + bytes);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + bytes, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, ch, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, bytes, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, channels[c]![i]!));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([buf], { type: "audio/wav" });
}

export function bufferToWav(b: AudioBuffer): Blob {
  return encodeWav(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)), b.sampleRate);
}

/** MP3 (128 kbps) via lamejs, loaded only when needed. */
export async function bufferToMp3(b: AudioBuffer, kbps = 128): Promise<Blob> {
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const ch = Math.min(2, b.numberOfChannels);
  const enc = new Mp3Encoder(ch, b.sampleRate, kbps);
  const toI16 = (f: Float32Array) => {
    const o = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) {
      const s = Math.max(-1, Math.min(1, f[i]!));
      o[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return o;
  };
  const L = toI16(b.getChannelData(0));
  const R = ch > 1 ? toI16(b.getChannelData(1)) : undefined;
  const parts: Uint8Array[] = [];
  const BLOCK = 1152 * 10;
  for (let i = 0; i < L.length; i += BLOCK) {
    const out = R ? enc.encodeBuffer(L.subarray(i, i + BLOCK), R.subarray(i, i + BLOCK)) : enc.encodeBuffer(L.subarray(i, i + BLOCK));
    if (out.length) parts.push(out);
    if (i % (BLOCK * 50) === 0) await new Promise((r) => setTimeout(r)); // keep the UI alive on long audio
  }
  const end = enc.flush();
  if (end.length) parts.push(end);
  return new Blob(parts as BlobPart[], { type: "audio/mpeg" });
}
