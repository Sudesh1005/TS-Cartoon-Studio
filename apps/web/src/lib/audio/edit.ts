import type { AudioClip, AudioTrack } from "@cartoon/schema";
import { useProject } from "../../store/project";
import { useWorkspace } from "../../store/workspace";
import { download, saveBuffer, saveToExports } from "../projectIO";
import { audioEnd, renderMix } from "./mix";
import { bufferDuration, getBuffer } from "./buffers";
import { bufferToMp3, bufferToWav } from "./wav";

const store = () => useProject.getState();
export const activeScene = () => store().project?.scenes.find((s) => s.id === store().activeSceneId);
const fail = (m: string) => useWorkspace.getState().patch({ error: m });
const MIN = 0.02; // shortest clip, seconds

const NAMES = { voice: "Voice", music: "Music", sfx: "SFX" } as const;

/** First track of that kind, or a new one. */
export function ensureTrack(kind: AudioTrack["kind"]): string {
  const sc = activeScene();
  const found = sc?.audioTracks.find((t) => t.kind === kind);
  if (found) return found.id;
  return addTrack(kind);
}

export function addTrack(kind: AudioTrack["kind"]): string {
  const sc = activeScene();
  const n = (sc?.audioTracks.filter((t) => t.kind === kind).length ?? 0) + 1;
  const id = crypto.randomUUID();
  store().addAudioTrack({ id, name: `${NAMES[kind]} ${n}`, kind, volume: 1, mute: false, solo: false });
  return id;
}

/** Put the whole asset on a track at `start`. */
export function placeAsset(assetId: string, trackId: string, start: number): string | null {
  const len = bufferDuration(assetId);
  if (len <= 0) {
    fail("That audio file is not loaded.");
    return null;
  }
  const id = crypto.randomUUID();
  store().addAudioClips([{ id, track: trackId, asset: assetId, start: Math.max(0, start), offset: 0, length: len, volume: 1, fadeIn: 0, fadeOut: 0 }]);
  return id;
}

/** Cut a clip in two at timeline time t. */
export function splitClip(clipId: string, t: number, frame = 1 / 30): boolean {
  const c = activeScene()?.audioClips.find((x) => x.id === clipId);
  if (!c) return false;
  if (t < c.start + frame || t > c.start + c.length - frame) {
    fail("Move the playhead inside the clip to split it.");
    return false;
  }
  const cut = t - c.start;
  const a: AudioClip = { ...c, id: crypto.randomUUID(), length: cut, fadeOut: 0 };
  const b: AudioClip = { ...c, id: crypto.randomUUID(), start: t, offset: c.offset + cut, length: c.length - cut, fadeIn: 0 };
  store().replaceAudioClips([c.id], [a, b]);
  return true;
}

/**
 * Merge clips into one new clip. They are mixed down ("bounced") into a new WAV in Audio/,
 * so clips from different files and with gaps between them are fine. Fades and clip volume are baked in.
 */
export async function mergeClips(ids: string[]): Promise<string | null> {
  const sc = activeScene();
  const clips = sc?.audioClips.filter((c) => ids.includes(c.id)) ?? [];
  if (!sc || clips.length < 2) {
    fail("Select two or more clips on the same track (Shift+click) to merge them.");
    return null;
  }
  const track = clips[0]!.track;
  if (clips.some((c) => c.track !== track)) {
    fail("Merge works on clips of one track. Move them to the same track first.");
    return null;
  }
  const start = Math.min(...clips.map((c) => c.start));
  const end = Math.max(...clips.map((c) => c.start + c.length));
  try {
    const mix = await renderMix(sc, end - start, getBuffer, 48000, clips, start);
    const asset = await saveBuffer(mix, "merged");
    if (!asset) return null;
    const id = crypto.randomUUID();
    store().replaceAudioClips(ids, [{ id, track, asset, start, offset: 0, length: mix.duration, volume: 1, fadeIn: 0, fadeOut: 0 }]);
    return id;
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** Trim/move helpers keep clips inside the asset. */
export function clampClip(c: AudioClip, patch: Partial<AudioClip>): Partial<AudioClip> {
  const dur = bufferDuration(c.asset);
  const next = { ...c, ...patch };
  next.start = Math.max(0, next.start);
  next.offset = Math.min(Math.max(0, next.offset), Math.max(0, dur - MIN));
  next.length = Math.max(MIN, Math.min(next.length, dur - next.offset));
  return { start: next.start, offset: next.offset, length: next.length };
}

export function sceneToFitAudio(): void {
  const sc = activeScene();
  if (!sc) return;
  const end = Math.ceil(audioEnd(sc) * 10) / 10;
  if (end > 0) store().updateScene(sc.id, { duration: Math.max(1, end) });
}

export type ExportFormat = "wav" | "mp3" | "webm";

/** Mix the active scene's audio and save it into Exports/ (and download it). */
export async function exportSceneAudio(format: ExportFormat, onStatus: (s: string) => void): Promise<void> {
  const sc = activeScene();
  const name = `${store().project?.name ?? "project"}_${sc?.name ?? "scene"}`;
  if (!sc || sc.audioClips.length === 0) {
    fail("There is no audio on this scene yet.");
    return;
  }
  const seconds = Math.max(sc.duration, audioEnd(sc));
  try {
    onStatus("Mixing…");
    const mix = await renderMix(sc, seconds, getBuffer);
    let blob: Blob;
    if (format === "wav") blob = bufferToWav(mix);
    else if (format === "mp3") {
      onStatus("Encoding MP3…");
      blob = await bufferToMp3(mix);
    } else {
      onStatus("Encoding WebM (real time)…");
      blob = await bufferToWebm(mix);
    }
    await saveToExports(blob, name, format);
    download(blob, `${name}.${format}`);
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  } finally {
    onStatus("");
  }
}

/** WebM/Opus through MediaRecorder: it can only run in real time. */
async function bufferToWebm(buf: AudioBuffer): Promise<Blob> {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
    throw new Error("This browser cannot record WebM/Opus. Use WAV or MP3.");
  }
  const ctx = new AudioContext({ sampleRate: buf.sampleRate });
  const dest = ctx.createMediaStreamDestination();
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(dest);
  const rec = new MediaRecorder(dest.stream, { mimeType: "audio/webm;codecs=opus" });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise<void>((res) => (rec.onstop = () => res()));
  rec.start();
  src.start();
  await new Promise<void>((res) => (src.onended = () => res()));
  rec.stop();
  await done;
  await ctx.close();
  return new Blob(parts, { type: "audio/webm" });
}
