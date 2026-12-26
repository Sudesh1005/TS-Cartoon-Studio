import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import type * as THREE from "three";
import type { Scene } from "@cartoon/schema";
import { RegistryContext, type Registry } from "../../lib/animation/registry";
import { SceneOverrideContext } from "../../lib/sceneContext";
import AnimationDriver from "../viewport/AnimationDriver";
import SceneEnvironment from "../viewport/SceneEnvironment";
import OutlineLayer from "../viewport/OutlineLayer";
import SceneObjects from "../viewport/SceneObjects";

/**
 * An invisible 3D view at the exact output size. It shows one scene at one time, on request, and hands
 * back the picture. It uses the same scene components as the editor viewport, so the video looks like the editor.
 */
export interface StageApi {
  width: number;
  height: number;
  /** Show `scene` at time `t` (seconds) and return the canvas holding that picture. */
  renderFrame: (scene: Scene, t: number) => Promise<HTMLCanvasElement>;
}

interface Pose {
  scene: Scene | null;
  t: number;
}

function Inner({ pose, applied, onGl }: { pose: Pose; applied: React.MutableRefObject<{ sceneId: string; t: number } | null>; onGl: (s: { gl: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera; size: { width: number; height: number } }) => void }) {
  const state = useThree();
  const registry = useMemo<Registry>(() => new Map(), []);
  useEffect(() => {
    onGl({ gl: state.gl, scene: state.scene, camera: state.camera, size: state.size });
  }, [state.gl, state.scene, state.camera, state.size, onGl]);
  const sceneId = pose.scene?.id ?? "";
  const onApplied = useCallback((t: number) => {
    applied.current = { sceneId, t };
  }, [applied, sceneId]);

  if (!pose.scene) return null;
  return (
    <RegistryContext.Provider value={registry}>
      <SceneOverrideContext.Provider value={pose.scene}>
        <SceneEnvironment />
        <SceneObjects readOnly />
        <OutlineLayer />
        <AnimationDriver time={pose.t} readOnly onApplied={onApplied} />
      </SceneOverrideContext.Provider>
    </RegistryContext.Provider>
  );
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export default function RenderStage({ width, height, onReady }: { width: number; height: number; onReady: (api: StageApi | null) => void }) {
  const [pose, setPose] = useState<Pose>({ scene: null, t: 0 });
  const applied = useRef<{ sceneId: string; t: number } | null>(null);
  const three = useRef<{ gl: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera; size: { width: number; height: number } } | null>(null);
  const lastScene = useRef<string>("");
  const onGl = useCallback((s: NonNullable<typeof three.current>) => {
    three.current = s;
  }, []);

  useEffect(() => {
    const api: StageApi = {
      width,
      height,
      renderFrame: async (scene, t) => {
        const sceneChanged = lastScene.current !== scene.id;
        applied.current = null;
        setPose({ scene, t });
        // Wait until the driver has posed everything for this exact scene and time.
        for (let i = 0; ; i++) {
          const a = applied.current as { sceneId: string; t: number } | null;
          const th = three.current;
          if (a && a.sceneId === scene.id && a.t === t && th && th.size.width === width && th.size.height === height) break;
          if (i > 2000) throw new Error("The 3D stage did not respond. Close other heavy tabs and try again.");
          await sleep(i < 20 ? 0 : 5);
        }
        if (sceneChanged) {
          lastScene.current = scene.id;
          await sleep(60); // background images / first-time model setup settle
        }
        const th = three.current!;
        th.gl.render(th.scene, th.camera);
        return th.gl.domElement;
      },
    };
    onReady(api);
    return () => onReady(null);
  }, [width, height, onReady]);

  return (
    <div style={{ position: "fixed", left: -100000, top: 0, width, height, pointerEvents: "none" }} aria-hidden>
      <Canvas
        shadows
        frameloop="never"
        dpr={1}
        camera={{ position: [6, 5, 8], fov: 50, near: 0.1, far: 500 }}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        style={{ width, height }}
      >
        <Inner pose={pose} applied={applied} onGl={onGl} />
      </Canvas>
    </div>
  );
}
