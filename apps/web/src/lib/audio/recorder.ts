import { getAudioContext } from "./buffers";

/** Raw PCM microphone recorder (lossless, pausable). Produces mono Float32 samples. */

const WORKLET = `
class Rec extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('cs-recorder', Rec);
`;

export interface MicDevice {
  id: string;
  label: string;
}

export async function listMics(): Promise<MicDevice[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === "audioinput")
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}` }));
}

/** Ask for permission (needed before device names are visible), then list the microphones. */
export async function requestMics(): Promise<MicDevice[]> {
  const s = await navigator.mediaDevices.getUserMedia({ audio: true });
  s.getTracks().forEach((t) => t.stop());
  return listMics();
}

export function micErrorMessage(e: unknown): string {
  const name = (e as DOMException)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "Microphone permission was denied. Allow it in the address bar (lock icon) and try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found (or the selected one was unplugged).";
  if (name === "NotReadableError") return "The microphone is in use by another app.";
  return e instanceof Error ? e.message : String(e);
}

export class Recorder {
  private chunks: Float32Array[] = [];
  private frames = 0;
  private paused = false;
  private peak = 0;
  readonly sampleRate: number;
  /** Rolling level history (0..1, one per ~50 ms) for the live meter. */
  readonly history: number[] = [];
  private acc = 0;
  private accN = 0;

  private constructor(
    private stream: MediaStream,
    private src: MediaStreamAudioSourceNode,
    private node: AudioWorkletNode,
    private sink: GainNode,
  ) {
    this.sampleRate = getAudioContext().sampleRate;
    node.port.onmessage = (e: MessageEvent<Float32Array>) => this.onData(e.data);
  }

  static async start(deviceId: string | undefined, cleanup: boolean): Promise<Recorder> {
    const ctx = getAudioContext();
    await ctx.resume();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        channelCount: 1,
        echoCancellation: cleanup,
        noiseSuppression: cleanup,
        autoGainControl: false,
      },
    });
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "cs-recorder", { numberOfOutputs: 1, channelCount: 1 });
    const sink = ctx.createGain();
    sink.gain.value = 0; // keeps the graph pulled without playing the mic through the speakers
    src.connect(node);
    node.connect(sink);
    sink.connect(ctx.destination);
    return new Recorder(stream, src, node, sink);
  }

  private onData(d: Float32Array) {
    let m = 0;
    for (let i = 0; i < d.length; i++) {
      const a = Math.abs(d[i]!);
      if (a > m) m = a;
    }
    if (m > this.peak) this.peak = m; // held until the meter reads it
    this.acc = Math.max(this.acc, m);
    this.accN += d.length;
    if (this.accN >= this.sampleRate * 0.05) {
      this.history.push(this.paused ? 0 : this.acc);
      if (this.history.length > 400) this.history.shift();
      this.acc = 0;
      this.accN = 0;
    }
    if (this.paused) return;
    this.chunks.push(d);
    this.frames += d.length;
  }

  /** Peak since the last read, falling smoothly (meter ballistics). */
  get level(): number {
    const v = this.paused ? 0 : this.peak;
    this.peak *= 0.85;
    return v;
  }
  get seconds(): number {
    return this.frames / this.sampleRate;
  }
  get isPaused(): boolean {
    return this.paused;
  }
  pause(): void {
    this.paused = true;
  }
  resume(): void {
    this.paused = false;
  }

  private close() {
    this.node.port.onmessage = null;
    this.src.disconnect();
    this.node.disconnect();
    this.sink.disconnect();
    this.stream.getTracks().forEach((t) => t.stop());
  }

  cancel(): void {
    this.close();
    this.chunks = [];
  }

  /** Stop and return the recording (mono). */
  stop(): { samples: Float32Array; sampleRate: number } {
    this.close();
    const samples = new Float32Array(this.frames);
    let o = 0;
    for (const c of this.chunks) {
      samples.set(c, o);
      o += c.length;
    }
    this.chunks = [];
    return { samples, sampleRate: this.sampleRate };
  }
}
