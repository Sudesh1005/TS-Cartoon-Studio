import { useLayoutEffect } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useRegistry } from "../../lib/animation/registry";
import { useActiveScene, useObjects } from "../../store/project";

/**
 * Cartoon ink line: every solid mesh of every scene object gets a slightly inflated copy that is drawn
 * inside-out in the line color ("inverted hull"), pushed outward in screen space by a constant number of pixels. It is real geometry, so it appears in the editor, in the
 * export and in the headless render alike, and it follows skeletons and morph targets.
 */
const INK = "ink-outline";
/** Line width for thickness 1, in clip space: 0.006 of the half frame height is about 2 px at 720p and 3 px at 1080p,
 * so the line looks the same at any camera distance and any output size. */
const BASE_WIDTH = 0.006;

// Hard edges (a box) split vertices, which would tear the hull apart at the corners. The hull therefore
// gets its own geometry with merged vertices and smooth normals.
const smoothCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function smoothHull(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const hit = smoothCache.get(src);
  if (hit) return hit;
  let out = src;
  try {
    if ((src.getAttribute("position")?.count ?? 0) < 150_000) {
      const g = src.clone();
      g.deleteAttribute("normal");
      g.deleteAttribute("uv");
      g.deleteAttribute("uv1");
      g.deleteAttribute("tangent");
      for (const k of Object.keys(g.attributes)) if (k.startsWith("color")) g.deleteAttribute(k);
      const merged = mergeVertices(g, 1e-4);
      merged.computeVertexNormals();
      out = merged;
    }
  } catch {
    out = src;
  }
  smoothCache.set(src, out);
  return out;
}

function inkMaterial(color: string, width: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0x000000, emissive: new THREE.Color(color), side: THREE.BackSide });
  m.toneMapped = false;
  m.fog = false;
  m.userData.uWidth = { value: width };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uInkWidth = m.userData.uWidth;
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", "uniform float uInkWidth;\nvoid main() {")
      .replace(
        "#include <project_vertex>",
        [
          "#include <project_vertex>",
          "  vec3 inkN = normalize(normalMatrix * objectNormal);",
          "  float inkL = length(inkN.xy);",
          "  vec2 inkD = inkL > 1e-4 ? inkN.xy / inkL : vec2(0.0);",
          "  float inkAspect = projectionMatrix[1][1] / projectionMatrix[0][0];",
          "  gl_Position.xy += vec2(inkD.x / inkAspect, inkD.y) * uInkWidth * gl_Position.w;",
        ].join("\n"),
      );
  };
  m.customProgramCacheKey = () => INK;
  return m;
}

const isSolid = (m: THREE.Mesh) => {
  const mats = Array.isArray(m.material) ? m.material : [m.material];
  if (m.geometry.type === "PlaneGeometry") return false; // flat cards would get a ring on both sides
  return mats.every((x) => x && !x.transparent && !(x as THREE.MeshBasicMaterial).wireframe);
};

function sync(root: THREE.Object3D, enabled: boolean, color: string, thickness: number) {
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !o.userData[INK] && !o.userData.noInk) meshes.push(o as THREE.Mesh);
  });
  for (const mesh of meshes) {
    const old = mesh.children.find((c) => c.userData[INK]) as THREE.Mesh | undefined;
    if (!enabled || !isSolid(mesh)) {
      if (old) {
        mesh.remove(old);
        (old.material as THREE.Material).dispose();
      }
      continue;
    }
    const width = BASE_WIDTH * thickness;
    if (old) {
      const mat = old.material as THREE.MeshLambertMaterial;
      mat.emissive.set(color);
      mat.userData.uWidth.value = width;
      continue;
    }
    const geo = smoothHull(mesh.geometry);
    const skin = mesh as THREE.SkinnedMesh;
    let hull: THREE.Mesh;
    if (skin.isSkinnedMesh) {
      const sm = new THREE.SkinnedMesh(geo, inkMaterial(color, width));
      sm.bind(skin.skeleton, skin.bindMatrix);
      hull = sm;
    } else {
      hull = new THREE.Mesh(geo, inkMaterial(color, width));
    }
    if (mesh.morphTargetInfluences && geo.morphAttributes.position) {
      hull.morphTargetInfluences = mesh.morphTargetInfluences; // same array: follows the face animation
      hull.morphTargetDictionary = mesh.morphTargetDictionary;
    }
    hull.userData[INK] = true;
    hull.name = "ink";
    hull.castShadow = false;
    hull.receiveShadow = false;
    hull.frustumCulled = mesh.frustumCulled;
    hull.raycast = () => {}; // clicks must hit the object, not its outline
    mesh.add(hull);
  }
}

/** Put this after <SceneObjects/> (and before the animation driver) inside a Canvas. */
export default function OutlineLayer() {
  const sc = useActiveScene();
  const objects = useObjects();
  const reg = useRegistry();
  const invalidate = useThree((s) => s.invalidate);
  const o = sc?.look?.outline;
  const enabled = o?.enabled ?? false;
  const color = o?.color ?? "#1b1b2f";
  const thickness = o?.thickness ?? 1;

  // Layout effect: runs in the same commit that created the objects, before the first frame is drawn.
  useLayoutEffect(() => {
    for (const h of reg.values()) if (h.group) sync(h.group, enabled, color, thickness);
    invalidate();
  }, [reg, objects, enabled, color, thickness, invalidate]);
  return null;
}
