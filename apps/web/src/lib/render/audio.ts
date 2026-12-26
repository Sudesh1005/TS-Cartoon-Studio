import type { Project } from "@cartoon/schema";
import { getBuffer } from "../audio/buffers";
import { scheduleScene } from "../audio/mix";
import { fadeRamps, trimAudioToDuration, type ExportPlan } from "./plan";

/** The whole video's soundtrack: every planned scene's audio laid end to end, with fade transitions. */
export async function renderProjectAudio(project: Project, plan: ExportPlan, sampleRate = 48000): Promise<AudioBuffer> {
  const length = Math.max(1, Math.ceil(plan.totalSeconds * sampleRate));
  const off = new OfflineAudioContext(2, length, sampleRate);
  const transitionOf = (id: string) => project.scenes.find((s) => s.id === id)!.transition;
  plan.scenes.forEach((ps, i) => {
    const sc = project.scenes.find((s) => s.id === ps.sceneId);
    if (!sc) return;
    const g = off.createGain();
    g.connect(off.destination);
    const pts = fadeRamps(ps, i, plan, transitionOf);
    if (pts.length) {
      g.gain.setValueAtTime(pts[0]![1], ps.start + pts[0]![0]);
      for (const [t, v] of pts.slice(1)) g.gain.linearRampToValueAtTime(v, ps.start + t);
    }
    scheduleScene(off, g, trimAudioToDuration(sc, ps.duration), getBuffer, 0, ps.start);
  });
  return off.startRendering();
}
