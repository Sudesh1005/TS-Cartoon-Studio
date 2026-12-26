import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { getTexture } from "../../lib/textures";
import { useAssets } from "../../store/assets";
import { useActiveScene } from "../../store/project";

function gradient(top: string, bottom: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 2;
  c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, top);
  grad.addColorStop(1, bottom);
  g.fillStyle = grad;
  g.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Sky/background, fog, ground, sun and ambient light of the active scene. */
export default function SceneEnvironment() {
  const sc = useActiveScene();
  const { scene, invalidate } = useThree();
  const textures = useAssets((s) => s.textures); // re-run when textures finish loading

  const bg = sc?.environment.background;
  useEffect(() => {
    if (!bg) return;
    let tex: THREE.Texture | null = null;
    if (bg.type === "color") {
      scene.background = new THREE.Color(bg.color);
    } else if (bg.type === "image" && bg.imageAssetId && getTexture(bg.imageAssetId)) {
      const src = getTexture(bg.imageAssetId)!;
      tex = src.clone();
      tex.flipY = true; // the shared copy follows the glTF convention (flipY false)
      tex.colorSpace = THREE.SRGBColorSpace;
      const img = src.image as { width: number; height: number };
      // A 2:1 picture is treated as a 360 panorama; anything else is a flat backdrop.
      if (img.width / img.height >= 1.9) tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.needsUpdate = true;
      scene.background = tex;
    } else {
      tex = gradient(bg.skyTop, bg.skyBottom);
      scene.background = tex;
    }
    invalidate();
    return () => {
      tex?.dispose();
    };
  }, [bg?.type, bg?.color, bg?.skyTop, bg?.skyBottom, bg?.imageAssetId, textures, scene, invalidate]);

  const light = sc?.lighting;
  const sunPos = useMemo<[number, number, number]>(() => {
    const az = ((light?.sunAzimuth ?? 45) * Math.PI) / 180;
    const el = ((light?.sunElevation ?? 55) * Math.PI) / 180;
    const d = 30;
    return [d * Math.cos(el) * Math.sin(az), d * Math.sin(el), d * Math.cos(el) * Math.cos(az)];
  }, [light?.sunAzimuth, light?.sunElevation]);

  if (!sc || !light) return null;
  const { fog, ground } = sc.environment;

  return (
    <>
      <hemisphereLight args={["#ffffff", "#667788", light.ambient]} />
      <directionalLight
        position={sunPos}
        intensity={light.sunIntensity}
        color={light.sunColor}
        castShadow={light.shadows}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-25}
        shadow-camera-right={25}
        shadow-camera-top={25}
        shadow-camera-bottom={-25}
        shadow-camera-near={1}
        shadow-camera-far={80}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      {fog.enabled && <fog attach="fog" args={[fog.color, fog.near, fog.far]} />}
      {ground.visible && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
          <circleGeometry args={[ground.size / 2, 64]} />
          <meshToonMaterial color={ground.color} />
        </mesh>
      )}
    </>
  );
}
