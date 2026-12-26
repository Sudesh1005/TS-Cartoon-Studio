import { keyEps, timeNow, toggleKey } from "../../lib/animation/edit";
import { keyIndexAt, trackFor } from "../../lib/animation/evaluate";
import { usePlayback } from "../../store/playback";
import { useActiveScene } from "../../store/project";

/**
 * Keyframe diamond for one channel of one object.
 * ◇ no animation, ◆ key at the playhead, ◈ animated but no key here.
 * Click to add a key at the playhead (value = what is shown now) or remove it.
 */
export default function KeyButton({ objectId, channel, value }: { objectId: string; channel: string; value: number[] }) {
  const scene = useActiveScene();
  usePlayback((s) => s.time); // re-render as the playhead moves
  const tr = scene && trackFor(scene.tracks, objectId, channel);
  const here = !!tr && keyIndexAt(tr.keys, timeNow(), keyEps()) >= 0;
  const glyph = here ? "◆" : tr ? "◈" : "◇";
  return (
    <button
      type="button"
      aria-label={`Key ${channel}`}
      title={here ? "Remove keyframe at playhead" : "Add keyframe at playhead"}
      onClick={() => toggleKey(objectId, channel, value)}
      className={`w-5 shrink-0 text-center leading-none ${here ? "text-accent" : tr ? "text-accent-2" : "text-muted hover:text-text"}`}
    >
      {glyph}
    </button>
  );
}
