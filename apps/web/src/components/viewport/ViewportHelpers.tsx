import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { usePlayback } from "../../store/playback";
import type { OrbitControls } from "three-stdlib";
import { useEditor } from "../../store/editor";
import { useActiveScene, useProject } from "../../store/project";
import { setCaptureView } from "../../lib/commands/capture";

/** Frames the selected object when the user presses F / "Frame". */
export function FocusController() {
  const { scene, camera, controls, invalidate } = useThree();
  const tick = useEditor((s) => s.focusTick);

  useEffect(() => {
    if (tick === 0) return;
    const id = useEditor.getState().selectedId;
    let target: THREE.Object3D | undefined;
    scene.traverse((o) => {
      if (o.userData.objectId === id) target = o;
    });
    const orbit = controls as OrbitControls | null;
    if (!target || !orbit) return;

    const box = new THREE.Box3().setFromObject(target, true); // precise: includes the current pose
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const fov = ((camera as THREE.PerspectiveCamera).fov * Math.PI) / 180;
    const dist = (Math.max(size.x, size.y, size.z) / (2 * Math.tan(fov / 2))) * 1.7 + size.z;
    const dir = camera.position.clone().sub(orbit.target).normalize();
    orbit.target.copy(center);
    camera.position.copy(center).addScaledVector(dir, Math.max(dist, 1));
    orbit.update();
    invalidate();
  }, [tick, scene, camera, controls, invalidate]);

  return null;
}

/** Lets the AI bridge take a picture of the viewport. */
export function CaptureHook() {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    setCaptureView({ gl, scene, camera });
    return () => setCaptureView(null);
  }, [gl, scene, camera]);
  return null;
}

/** Development only: lets automated tests inspect the three.js scene. */
export function DevHook() {
  const state = useThree();
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { __cartoon?: Record<string, unknown> };
    w.__cartoon = { ...w.__cartoon, three: state };
  }, [state]);
  return null;
}

/**
 * Saves the current view as the scene camera / flies to the saved one.
 * Also switches to a scene's saved camera when you change scene.
 */
export function SceneCameraController() {
  const { camera, controls, invalidate } = useThree();
  const cmd = useEditor((s) => s.cameraCmd);
  const scene = useActiveScene();
  const saved = scene?.camera;

  const goTo = (c: NonNullable<typeof saved>) => {
    const orbit = controls as OrbitControls | null;
    const cam = camera as THREE.PerspectiveCamera;
    cam.position.set(...c.position);
    cam.fov = c.fov;
    cam.updateProjectionMatrix();
    if (orbit) {
      orbit.target.set(...c.target);
      orbit.update();
    }
    invalidate();
  };

  useEffect(() => {
    const { activeSceneId } = useProject.getState();
    if (!cmd.kind || !activeSceneId) return;
    const orbit = controls as OrbitControls | null;
    if (cmd.kind === "save" && orbit) {
      useProject.getState().updateScene(activeSceneId, {
        camera: {
          position: camera.position.toArray() as [number, number, number],
          target: orbit.target.toArray() as [number, number, number],
          fov: (camera as THREE.PerspectiveCamera).fov,
        },
      });
    } else if (cmd.kind === "key" && orbit) {
      // Keyframe the camera (position, look-at target, field of view) at the playhead.
      const t = usePlayback.getState().time;
      const p = camera.position.toArray();
      const tg = orbit.target.toArray();
      const fov = (camera as THREE.PerspectiveCamera).fov;
      const { setKey } = useProject.getState();
      setKey("camera", "cam.position", t, p, { initial: p });
      setKey("camera", "cam.target", t, tg, { initial: tg });
      setKey("camera", "cam.fov", t, [fov], { initial: [fov] });
    } else if (cmd.kind === "go" && saved) goTo(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cmd.tick]);

  // Switching scene: show that scene's saved camera, if it has one.
  useEffect(() => {
    if (saved) goTo(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene?.id]);

  // Field-of-view slider in the Scene panel.
  useEffect(() => {
    if (!saved) return;
    const cam = camera as THREE.PerspectiveCamera;
    if (cam.fov !== saved.fov) {
      cam.fov = saved.fov;
      cam.updateProjectionMatrix();
      invalidate();
    }
  }, [saved?.fov, camera, invalidate, saved]);

  return null;
}
