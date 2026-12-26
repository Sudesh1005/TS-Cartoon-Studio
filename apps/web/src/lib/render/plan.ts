import { frameSize, type AudioClip, type Project, type Scene } from "@cartoon/schema";

/**
 * The export plan: which scene and which time every video frame shows. Pure data, no
 * browser APIs, so the browser exporter and the headless/GitHub Actions renderer agree frame for frame.
 */
export interface PlannedScene {
  sceneId: string;
  name: string;
  /** Seconds from the start of the video. */
  start: number;
  duration: number;
  /** First frame index of this scene in the whole video, and how many frames it has. */
  startFrame: number;
  frames: number;
}

export interface ExportPlan {
  width: number;
  height: number;
  fps: number;
  scenes: PlannedScene[];
  totalFrames: number;
  totalSeconds: number;
}

export interface FrameInfo {
  sceneIndex: number;
  /** Time inside the scene, seconds. */
  t: number;
  /** 0 = normal picture, 1 = fully black (fade transitions). */
  black: number;
}

export function makePlan(project: Project, sceneIds?: string[]): ExportPlan {
  const { width, height } = frameSize(project.settings.resolution, project.settings.aspect);
  const fps = project.settings.fps;
  const chosen = sceneIds ? sceneIds.map((id) => project.scenes.find((s) => s.id === id)).filter((s): s is Scene => !!s) : project.scenes;
  const scenes: PlannedScene[] = [];
  let startFrame = 0;
  for (const sc of chosen) {
    const frames = Math.max(1, Math.round(sc.duration * fps));
    scenes.push({ sceneId: sc.id, name: sc.name, start: startFrame / fps, duration: frames / fps, startFrame, frames });
    startFrame += frames;
  }
  return { width, height, fps, scenes, totalFrames: startFrame, totalSeconds: startFrame / fps };
}

/** Which scene/time/fade a global frame index shows. `sceneOf` supplies each scene's transition. */
export function frameInfo(plan: ExportPlan, frame: number, transitionOf: (sceneId: string) => Scene["transition"]): FrameInfo {
  let i = plan.scenes.length - 1;
  for (let k = 0; k < plan.scenes.length; k++) {
    if (frame < plan.scenes[k]!.startFrame + plan.scenes[k]!.frames) {
      i = k;
      break;
    }
  }
  const sc = plan.scenes[i]!;
  const local = frame - sc.startFrame;
  const t = local / plan.fps;
  let black = 0;
  const out = transitionOf(sc.sceneId);
  if (out.type === "fade") {
    const half = out.duration / 2;
    const left = sc.duration - t; // seconds until this scene ends
    if (left < half) black = Math.max(black, 1 - left / half);
  }
  const prev = plan.scenes[i - 1];
  if (prev) {
    const pin = transitionOf(prev.sceneId);
    if (pin.type === "fade") {
      const half = pin.duration / 2;
      if (t < half) black = Math.max(black, 1 - t / half);
    }
  }
  return { sceneIndex: i, t, black: Math.min(1, Math.max(0, black)) };
}

/** Audio clips cut off at the scene end, so a long voice clip cannot bleed into the next scene. */
export function trimAudioToDuration(scene: Pick<Scene, "audioTracks" | "audioClips" | "duration">, duration: number) {
  const clips: AudioClip[] = [];
  for (const c of scene.audioClips) {
    if (c.start >= duration) continue;
    clips.push(c.start + c.length > duration ? { ...c, length: duration - c.start, fadeOut: 0 } : c);
  }
  return { audioTracks: scene.audioTracks, audioClips: clips };
}

/** Gain over time for a scene's audio under fade transitions: [time in scene, gain] breakpoints. */
export function fadeRamps(
  scene: PlannedScene,
  index: number,
  plan: ExportPlan,
  transitionOf: (sceneId: string) => Scene["transition"],
): [number, number][] {
  const pts: [number, number][] = [];
  const prev = plan.scenes[index - 1];
  if (prev && transitionOf(prev.sceneId).type === "fade") {
    const half = transitionOf(prev.sceneId).duration / 2;
    pts.push([0, 0], [Math.min(half, scene.duration), 1]);
  }
  const out = transitionOf(scene.sceneId);
  if (out.type === "fade") {
    const half = out.duration / 2;
    pts.push([Math.max(0, scene.duration - half), 1], [scene.duration, 0]);
  }
  return pts;
}
