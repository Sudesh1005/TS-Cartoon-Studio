import type { AudioClip, AudioTrack, Scene } from "@cartoon/schema";

type AudioScene = Pick<Scene, "audioTracks" | "audioClips">;

/**
 * Schedule every audio clip of a scene onto `ctx`, starting playback at timeline time `from`,
 * which happens at ctx time `ctxStart`. Used for live playback and for offline mixdown, so what
 * you hear while editing is exactly what gets exported.
 * Returns a function that stops everything that was scheduled.
 */
export function scheduleScene(
  ctx: BaseAudioContext,
  dest: AudioNode,
  scene: AudioScene,
  getBuffer: (asset: string) => AudioBuffer | undefined,
  from: number,
  ctxStart: number,
  /** Only these clips (used when bouncing a selection). Track volume/mute are ignored then. */
  only?: AudioClip[],
): () => void {
  const sources: AudioBufferSourceNode[] = [];
  const anySolo = scene.audioTracks.some((t) => t.solo);
  const trackGain = new Map<string, GainNode>();

  const gainFor = (t: AudioTrack | undefined): GainNode => {
    const id = t?.id ?? "";
    let g = trackGain.get(id);
    if (!g) {
      g = ctx.createGain();
      const audible = only ? true : t ? !t.mute && (!anySolo || t.solo) : false;
      g.gain.value = only ? 1 : audible ? t!.volume : 0;
      g.connect(dest);
      trackGain.set(id, g);
    }
    return g;
  };

  for (const c of only ?? scene.audioClips) {
    const buf = getBuffer(c.asset);
    if (!buf) continue;
    const end = c.start + c.length;
    if (end <= from) continue;
    const track = scene.audioTracks.find((t) => t.id === c.track);
    if (!only && !track) continue;
    const skip = Math.max(0, from - c.start);
    const when = ctxStart + Math.max(0, c.start - from);
    const offset = c.offset + skip;
    const dur = Math.min(c.length - skip, buf.duration - offset);
    if (dur <= 0) continue;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const cg = ctx.createGain();
    const cs = ctxStart + (c.start - from); // clip start on the ctx clock (may be in the past)
    const fi = Math.min(c.fadeIn, c.length);
    const fo = Math.min(c.fadeOut, c.length - fi);
    cg.gain.setValueAtTime(fi > 0 ? 0 : c.volume, cs);
    if (fi > 0) cg.gain.linearRampToValueAtTime(c.volume, cs + fi);
    if (fo > 0) {
      cg.gain.setValueAtTime(c.volume, cs + c.length - fo);
      cg.gain.linearRampToValueAtTime(0, cs + c.length);
    }
    src.connect(cg);
    cg.connect(gainFor(track));
    src.start(when, offset, dur);
    sources.push(src);
  }

  return () => {
    for (const s of sources) {
      try {
        s.stop();
      } catch {
        /* already finished */
      }
      s.disconnect();
    }
    for (const g of trackGain.values()) g.disconnect();
  };
}

/** Render a scene's audio to one buffer, faster than real time. */
export async function renderMix(
  scene: AudioScene,
  seconds: number,
  getBuffer: (asset: string) => AudioBuffer | undefined,
  sampleRate = 48000,
  only?: AudioClip[],
  from = 0,
): Promise<AudioBuffer> {
  const length = Math.max(1, Math.ceil(seconds * sampleRate));
  const off = new OfflineAudioContext(2, length, sampleRate);
  scheduleScene(off, off.destination, scene, getBuffer, from, 0, only);
  return off.startRendering();
}

/** Seconds covered by the last audio clip end. */
export const audioEnd = (scene: AudioScene) => scene.audioClips.reduce((m, c) => Math.max(m, c.start + c.length), 0);
