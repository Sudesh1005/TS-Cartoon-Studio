import type { AudioClip } from "@cartoon/schema";
import { useEditor } from "../../store/editor";
import { usePlayback } from "../../store/playback";
import { useProject } from "../../store/project";
import { useWorkspace } from "../../store/workspace";
import { getBuffer } from "../audio/buffers";
import { suggestVisemes } from "./auto";
import { VISEME_CHANNEL } from "./visemes";

const store = () => useProject.getState();
const scene = () => store().project?.scenes.find((s) => s.id === store().activeSceneId);

/** Put a mouth shape on the lip-sync track at the playhead (works while playing: tap along with the voice). */
export function addVisemeKey(objectId: string, viseme: number, amount = 1): void {
  const fps = store().project?.settings.fps ?? 30;
  const t = Math.round(usePlayback.getState().time * fps) / fps;
  store().setKey(objectId, VISEME_CHANNEL, t, [viseme, amount], { ease: "hold" });
  const tr = scene()?.tracks.find((x) => x.object === objectId && x.channel === VISEME_CHANNEL);
  if (tr) useEditor.getState().selectKey({ trackId: tr.id, t });
}

/** Clips to analyse: the selected audio clips, or else every voice clip. */
export function sourceClips(): AudioClip[] {
  const sc = scene();
  if (!sc) return [];
  const sel = useEditor.getState().selectedAudio;
  if (sel.length) return sc.audioClips.filter((c) => sel.includes(c.id));
  const voice = new Set(sc.audioTracks.filter((t) => t.kind === "voice").map((t) => t.id));
  return sc.audioClips.filter((c) => voice.has(c.track));
}

/** Generate starter mouth keys from the voice. Returns how many keys were written. */
export function generateFromAudio(objectId: string, sensitivity: number): number {
  const clips = sourceClips();
  if (!clips.length) {
    useWorkspace.getState().patch({ error: "There is no voice audio to analyse. Record or import a voice clip first (Voice tab), or select a clip." });
    return 0;
  }
  let total = 0;
  for (const c of clips) {
    const buf = getBuffer(c.asset);
    if (!buf) continue;
    const keys = suggestVisemes(buf, c.offset, c.length, c.start, sensitivity);
    store().replaceKeys(
      objectId,
      VISEME_CHANNEL,
      c.start,
      c.start + c.length,
      keys.map((k) => ({ t: k.t, v: [k.viseme, k.amount], ease: "hold" as const })),
    );
    total += keys.length;
  }
  return total;
}
