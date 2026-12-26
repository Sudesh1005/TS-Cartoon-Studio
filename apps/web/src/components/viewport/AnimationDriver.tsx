import { useLayoutEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";
import type { OrbitControls } from "three-stdlib";
import type { CharacterState } from "@cartoon/schema";
import { evaluateScene } from "../../lib/animation/evaluate";
import { useClipDuration } from "../../lib/animation/hooks";
import { useRegistry } from "../../lib/animation/registry";
import { getTexture } from "../../lib/textures";
import { lipPose } from "../../lib/lipsync/visemes";
import { useEditor } from "../../store/editor";
import { useAssets } from "../../store/assets";
import { usePlayback } from "../../store/playback";
import { useActiveScene } from "../../store/project";

const EMPTY: CharacterState = { morphs: {}, bones: {}, materials: {}, hiddenMeshes: [] };

/**
 * Applies the animation at the playhead to the live three.js objects.
 * Renders nothing; it only runs when the time or the scene data changes.
 */
/**
 * time: pose at this time instead of the editor playhead (export stage).
 * readOnly: the export stage. The camera is fully driven (saved camera + camera keys) and the editor-only
 * mouth preview is ignored. onApplied fires after every pass, so an exporter can wait for a frame to be ready.
 */
export default function AnimationDriver({ time: fixedTime, readOnly = false, onApplied }: { time?: number; readOnly?: boolean; onApplied?: (time: number) => void }) {
  const handles = useRegistry();
  const { camera, controls, invalidate } = useThree();
  const scene = useActiveScene();
  const playhead = usePlayback((s) => s.time);
  const time = fixedTime ?? playhead;
  const textures = useAssets((s) => s.textures);
  const dur = useClipDuration();
  const editorPreview = useEditor((s) => s.previewViseme);
  const preview = readOnly ? null : editorPreview;
  const driven = useRef(new Set<string>());

  useLayoutEffect(() => {
    if (!scene) return;
    const byId = new Map(scene.objects.map((o) => [o.id, o]));
    const pose = evaluateScene(scene, time, dur);
    if (preview && byId.has(preview.objectId)) {
      // Palette click: show this mouth shape now, without a keyframe.
      let op = pose.objects.get(preview.objectId);
      if (!op) pose.objects.set(preview.objectId, (op = { morphs: {}, bones: {}, clip: null }));
      op.viseme = { [preview.viseme]: 1 };
    }

    for (const [id, p] of pose.objects) {
      const h = handles.get(id);
      const obj = byId.get(id);
      if (!h?.group || !obj) continue;
      h.group.position.set(...(p.position ?? obj.position));
      h.group.rotation.set(...(p.rotation ?? obj.rotation));
      h.group.scale.set(...(p.scale ?? obj.scale));
      h.group.visible = p.visible ?? obj.visible;

      if (h.instance) {
        const clipNodes = p.clip ? h.instance.playClip(p.clip.name, p.clip.time) : h.instance.playClip(null, 0);
        const base = obj.character ?? EMPTY;
        const morphs = { ...base.morphs, ...p.morphs };
        const bones = { ...base.bones, ...p.bones };
        // Lip-sync on top of whatever else is animated.
        const lip = lipPose(base.lipsync, p.viseme ?? {});
        for (const [k, v] of Object.entries(lip.morphs)) morphs[k] = Math.min(1, (morphs[k] ?? 0) + v);
        for (const [k, v] of Object.entries(lip.bones)) {
          const cur = bones[k] ?? [0, 0, 0];
          bones[k] = [cur[0] + v[0], cur[1] + v[1], cur[2] + v[2]];
        }
        h.instance.applyPose({ ...base, morphs, bones }, clipNodes);
        h.instance.setMouth(base.lipsync?.mode === "sprite" ? base.lipsync.sprite : undefined, p.viseme ?? {});
      }
    }

    // Objects that were animated a moment ago but no longer are: back to their static look.
    for (const id of driven.current) {
      if (pose.objects.has(id)) continue;
      const h = handles.get(id);
      const obj = byId.get(id);
      if (!h?.group || !obj) continue;
      h.group.position.set(...obj.position);
      h.group.rotation.set(...obj.rotation);
      h.group.scale.set(...obj.scale);
      h.group.visible = obj.visible;
      h.instance?.playClip(null, 0);
      h.instance?.apply(obj.character, getTexture);
    }
    driven.current = new Set(pose.objects.keys());

    const cam = pose.camera;
    const orbit = controls as OrbitControls | null;
    if (readOnly) {
      const base = scene.camera;
      const c = camera as import("three").PerspectiveCamera;
      c.position.set(...(cam?.position ?? base?.position ?? [6, 5, 8]));
      const fov = cam?.fov ?? base?.fov ?? 50;
      if (c.fov !== fov) {
        c.fov = fov;
        c.updateProjectionMatrix();
      }
      c.lookAt(...(cam?.target ?? base?.target ?? [0, 0, 0]));
      c.updateMatrixWorld();
    } else if (cam) {
      const c = camera as import("three").PerspectiveCamera;
      if (cam.position) c.position.set(...cam.position);
      if (cam.fov !== undefined && c.fov !== cam.fov) {
        c.fov = cam.fov;
        c.updateProjectionMatrix();
      }
      if (cam.target && orbit) {
        orbit.target.set(...cam.target);
        orbit.update();
      }
    }
    invalidate();
    onApplied?.(time);
  }, [scene, time, textures, dur, preview, camera, controls, invalidate, handles, readOnly]);

  return null;
}
