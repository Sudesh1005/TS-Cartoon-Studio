import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import type { Project } from "@cartoon/schema";
import type { StageApi } from "../../components/export/RenderStage";
import { renderProjectAudio } from "./audio";
import { compose } from "./compose";
import { loadCaptionFont } from "../captions";
import { frameInfo, type ExportPlan } from "./plan";

export interface ExportProgress {
  phase: "audio" | "video" | "finishing";
  frame: number;
  totalFrames: number;
  /** Seconds of wall time since the export started. */
  elapsed: number;
  /** Rough seconds left (0 until enough frames are done). */
  eta: number;
  scene: string;
}

export interface ExportResult {
  blob: Blob;
  audioCodec: "aac" | "opus" | "none";
  seconds: number;
  videoCodec: string;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** H.264 level by size and rate (Level 3.1 up to 720p30, 4.2 above). */
function avcCodec(w: number, h: number, fps: number): string {
  const rate = w * h * fps;
  return rate > 1280 * 720 * 30 ? "avc1.64002A" : "avc1.64001F";
}

function bitrate(w: number, h: number, fps: number): number {
  // About 0.09 bits per pixel per frame: ~5.6 Mbps at 720p30, ~8 Mbps-class at 1080p30.
  return Math.round(Math.max(2_000_000, Math.min(30_000_000, w * h * fps * 0.09)));
}

export function canExportInBrowser(): string | null {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") {
    return "This browser has no WebCodecs video encoder. Use a recent Chrome or Edge, or render on GitHub Actions.";
  }
  return null;
}

/**
 * Render the plan frame by frame through the stage and encode H.264 + AAC (or Opus) into an MP4,
 * entirely in this browser. `signal` aborts cleanly.
 */
export async function exportVideo(opts: {
  project: Project;
  plan: ExportPlan;
  stage: StageApi;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
  onFrame?: (canvas: HTMLCanvasElement) => void;
}): Promise<ExportResult> {
  const { project, plan, stage, signal, onProgress } = opts;
  const { width, height, fps, totalFrames } = plan;
  const t0 = performance.now();
  const transitionOf = (id: string) => project.scenes.find((s) => s.id === id)!.transition;
  const report = (phase: ExportProgress["phase"], frame: number, scene = "") => {
    const elapsed = (performance.now() - t0) / 1000;
    onProgress({ phase, frame, totalFrames, elapsed, eta: frame > 10 ? (elapsed / frame) * (totalFrames - frame) : 0, scene });
  };
  const checkAbort = () => {
    if (signal.aborted) throw new DOMException("Export cancelled", "AbortError");
  };

  // ---- codecs
  const vCodec = avcCodec(width, height, fps);
  const vConfig: VideoEncoderConfig = { codec: vCodec, width, height, bitrate: bitrate(width, height, fps), framerate: fps, avc: { format: "avc" }, latencyMode: "quality" };
  const vSupport = await VideoEncoder.isConfigSupported(vConfig);
  if (!vSupport.supported) throw new Error(`This browser cannot encode H.264 at ${width}×${height}. Try 720p, or render on GitHub Actions.`);

  // ---- audio first (fast, offline), so a problem shows before the slow video part
  report("audio", 0);
  const hasAudio = project.scenes.some((s) => plan.scenes.some((p) => p.sceneId === s.id) && s.audioClips.length > 0);
  let audio: AudioBuffer | null = null;
  let audioCodec: ExportResult["audioCodec"] = "none";
  let aacOk = false;
  const sampleRate = 48000;
  if (hasAudio && typeof AudioEncoder !== "undefined") {
    audio = await renderProjectAudio(project, plan, sampleRate);
    aacOk = !!(await AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate, numberOfChannels: 2, bitrate: 160_000 })).supported;
    const opusOk = !aacOk && !!(await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate, numberOfChannels: 2, bitrate: 160_000 })).supported;
    audioCodec = aacOk ? "aac" : opusOk ? "opus" : "none";
    if (audioCodec === "none") audio = null;
  }
  checkAbort();

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width, height, frameRate: fps },
    audio: audio ? { codec: audioCodec === "aac" ? "aac" : "opus", sampleRate, numberOfChannels: 2 } : undefined,
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });

  let encError: Error | null = null;
  const venc = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (encError = e instanceof Error ? e : new Error(String(e))),
  });
  venc.configure(vConfig);

  let aenc: AudioEncoder | null = null;
  if (audio) {
    aenc = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => (encError = e instanceof Error ? e : new Error(String(e))),
    });
    aenc.configure({ codec: audioCodec === "aac" ? "mp4a.40.2" : "opus", sampleRate, numberOfChannels: 2, bitrate: 160_000 });
  }

  // Feed audio one second at a time, interleaved with video, so the file is muxed in time order.
  let audioFed = 0; // frames (samples) fed so far
  const feedAudio = (untilSeconds: number) => {
    if (!audio || !aenc) return;
    const end = Math.min(audio.length, Math.floor(untilSeconds * sampleRate));
    const CHUNK = 4800;
    while (audioFed < end) {
      const n = Math.min(CHUNK, end - audioFed);
      const planar = new Float32Array(n * 2);
      planar.set(audio.getChannelData(0).subarray(audioFed, audioFed + n), 0);
      planar.set(audio.getChannelData(Math.min(1, audio.numberOfChannels - 1)).subarray(audioFed, audioFed + n), n);
      const data = new AudioData({ format: "f32-planar", sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((audioFed / sampleRate) * 1e6), data: planar });
      aenc.encode(data);
      data.close();
      audioFed += n;
    }
  };

  await loadCaptionFont(); // subtitles need the font before the first frame
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;

  try {
    for (let i = 0; i < totalFrames; i++) {
      checkAbort();
      if (encError) throw encError;
      const info = frameInfo(plan, i, transitionOf);
      const ps = plan.scenes[info.sceneIndex]!;
      const scene = project.scenes.find((s) => s.id === ps.sceneId)!;
      const picture = await stage.renderFrame(scene, info.t);
      compose(out, picture, info.black, { scene, t: info.t, style: project.settings.captions }, scene.look.grade);
      const frame = new VideoFrame(out, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      venc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      if (i % fps === 0) feedAudio((i + fps) / fps + 0.25);
      while (venc.encodeQueueSize > 6) {
        checkAbort();
        await sleep(2);
      }
      if (i % 3 === 0) {
        report("video", i + 1, ps.name);
        opts.onFrame?.(out);
        await sleep(0); // let the page breathe: progress bar, cancel button
      }
    }
    feedAudio(plan.totalSeconds + 1);
    report("finishing", totalFrames);
    await venc.flush();
    if (aenc) await aenc.flush();
    if (encError) throw encError;
    muxer.finalize();
  } finally {
    if (venc.state !== "closed") venc.close();
    if (aenc && aenc.state !== "closed") aenc.close();
  }
  return { blob: new Blob([target.buffer], { type: "video/mp4" }), audioCodec, seconds: plan.totalSeconds, videoCodec: vCodec };
}
