import { useMemo } from "react";
import { evaluateScene, type ObjectPose } from "./evaluate";
import { useAssets } from "../../store/assets";
import { usePlayback } from "../../store/playback";
import { useActiveScene } from "../../store/project";

/** Clip length lookup for evaluateScene. */
export function useClipDuration() {
  const models = useAssets((s) => s.models);
  const scene = useActiveScene();
  return useMemo(() => {
    const assetOf = new Map(scene?.objects.map((o) => [o.id, o.assetId]));
    return (objectId: string, clip: string) => {
      const a = assetOf.get(objectId);
      return models.find((m) => m.id === a)?.clipDurations[clip] ?? 0;
    };
  }, [models, scene?.objects]);
}

/** The animated state of one object at the playhead (undefined if it has no animation). */
export function usePose(objectId: string | null | undefined): ObjectPose | undefined {
  const scene = useActiveScene();
  const time = usePlayback((s) => s.time);
  const dur = useClipDuration();
  return useMemo(
    () => (scene && objectId ? evaluateScene(scene, time, dur).objects.get(objectId) : undefined),
    [scene, time, dur, objectId],
  );
}
