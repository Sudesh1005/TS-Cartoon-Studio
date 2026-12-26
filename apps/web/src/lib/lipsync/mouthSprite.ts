import * as THREE from "three";
import { VISEMES } from "./visemes";

/**
 * A drawn cartoon mouth, one picture per viseme, generated with canvas (no art files needed).
 * It is attached to a bone, so it works on any model, even one with no face rig at all.
 */
const cache = new Map<string, THREE.CanvasTexture[]>();

/** [width, height] of the mouth opening as a fraction of the canvas, per viseme id. */
const SHAPES: [number, number][] = [
  [0.5, 0.06], // rest: a line
  [0.55, 0.62], // A
  [0.7, 0.34], // E
  [0.72, 0.16], // I
  [0.36, 0.52], // O
  [0.24, 0.3], // U
  [0.5, 0.04], // MBP: pressed shut
  [0.55, 0.14], // FV
];

function draw(color: string): THREE.CanvasTexture[] {
  return VISEMES.map((v) => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const [w, h] = SHAPES[v.id]!;
    const cx = 64;
    const cy = 64;
    const rw = (w * 128) / 2;
    const rh = Math.max(2, (h * 128) / 2);
    g.lineJoin = "round";
    g.lineCap = "round";
    if (h <= 0.07) {
      g.strokeStyle = color;
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(cx - rw, cy);
      g.quadraticCurveTo(cx, cy + 6, cx + rw, cy);
      g.stroke();
    } else {
      g.fillStyle = color;
      g.beginPath();
      g.ellipse(cx, cy, rw, rh, 0, 0, Math.PI * 2);
      g.fill();
      if (h > 0.2) {
        // tongue
        g.fillStyle = "#e0707a";
        g.beginPath();
        g.ellipse(cx, cy + rh * 0.45, rw * 0.5, rh * 0.38, 0, 0, Math.PI * 2);
        g.fill();
      }
      if (v.key === "FV") {
        g.fillStyle = "#ffffff"; // upper teeth over the lower lip
        g.fillRect(cx - rw * 0.7, cy - rh, rw * 1.4, rh * 0.8);
      }
      g.strokeStyle = "rgba(0,0,0,.55)";
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(cx, cy, rw, rh, 0, 0, Math.PI * 2);
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

export function mouthTextures(color: string): THREE.CanvasTexture[] {
  let t = cache.get(color);
  if (!t) cache.set(color, (t = draw(color)));
  return t;
}

export interface MouthSprite {
  mesh: THREE.Mesh;
  show: (viseme: number) => void;
  dispose: () => void;
}

export function createMouthSprite(bone: THREE.Object3D, offset: [number, number, number], size: number, color: string): MouthSprite {
  const textures = mouthTextures(color);
  const mat = new THREE.MeshBasicMaterial({ map: textures[0], transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.name = "__mouth";
  mesh.position.set(...offset);
  mesh.scale.setScalar(size);
  mesh.renderOrder = 10;
  mesh.userData.viseme = 0;
  bone.add(mesh);
  return {
    mesh,
    show: (id) => {
      const tex = textures[id] ?? textures[0]!;
      if (mat.map !== tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
      mesh.userData.viseme = id;
    },
    dispose: () => {
      bone.remove(mesh);
      mesh.geometry.dispose();
      mat.dispose();
    },
  };
}
