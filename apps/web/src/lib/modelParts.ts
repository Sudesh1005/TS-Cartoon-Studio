import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { CharacterState, Lipsync } from "@cartoon/schema";
import { createMouthSprite, type MouthSprite } from "./lipsync/mouthSprite";

/**
 * Stable names for the editable parts of a model. The SAME traversal is used
 * when a model is imported (to list parts) and when an instance is created
 * (to apply saved edits), so keys always match.
 */
export interface Parts {
  meshes: { key: string; mesh: THREE.Mesh }[];
  materials: { key: string; mat: THREE.Material }[];
  bones: { key: string; bone: THREE.Bone }[];
}

function unique(base: string, used: Set<string>): string {
  let k = base;
  for (let n = 2; used.has(k); n++) k = `${base}_${n}`;
  used.add(k);
  return k;
}

export function collectParts(root: THREE.Object3D): Parts {
  const parts: Parts = { meshes: [], materials: [], bones: [] };
  const usedMesh = new Set<string>();
  const usedMat = new Set<string>();
  const usedBone = new Set<string>();
  const seen = new Set<THREE.Material>();

  root.traverse((o) => {
    if ((o as THREE.Bone).isBone) {
      parts.bones.push({ key: unique(o.name || `bone_${parts.bones.length}`, usedBone), bone: o as THREE.Bone });
    }
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    parts.meshes.push({ key: unique(mesh.name || `mesh_${parts.meshes.length}`, usedMesh), mesh });
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (seen.has(m)) continue;
      seen.add(m);
      parts.materials.push({ key: unique(m.name || `material_${parts.materials.length}`, usedMat), mat: m });
    }
  });
  return parts;
}

/* ---------- toon (cel) shading ---------- */

let gradient: THREE.DataTexture | null = null;
export function toonGradient(): THREE.DataTexture {
  if (!gradient) {
    gradient = new THREE.DataTexture(new Uint8Array([85, 170, 255]), 3, 1, THREE.RedFormat);
    gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
    gradient.needsUpdate = true;
  }
  return gradient;
}

type Colored = THREE.Material & { color?: THREE.Color; map?: THREE.Texture | null };

function makeToon(src: Colored): THREE.MeshToonMaterial {
  const t = new THREE.MeshToonMaterial({
    color: src.color ? src.color.clone() : new THREE.Color("#ffffff"),
    map: src.map ?? null,
    gradientMap: toonGradient(),
    side: src.side,
    transparent: src.transparent,
    opacity: src.opacity,
    alphaTest: src.alphaTest,
  });
  t.name = src.name;
  return t;
}

/* ---------- an editable copy of a model ---------- */

const NO_STATE: CharacterState = { morphs: {}, bones: {}, materials: {}, hiddenMeshes: [] };

export interface ModelInstance {
  root: THREE.Object3D;
  parts: Parts;
  /**
   * Play the model's built-in clip `name` frozen at `time` seconds (null = no clip).
   * Returns the names of the nodes the clip drives, or null when no clip is active.
   */
  playClip: (name: string | null, time: number) => Set<string> | null;
  /** Only morphs + bone pose (fast; used every animation frame). */
  applyPose: (state: CharacterState | undefined, clipNodes: Set<string> | null) => void;
  /** Apply a character state (expressions, pose, looks). Cheap; call on every change. */
  apply: (state: CharacterState | undefined, getTexture: (assetId: string) => THREE.Texture | undefined) => void;
  /**
   * Lip-sync mouth picture (rig mode "sprite"). Pass the sprite settings (or undefined to remove it) and the
   * current viseme weights. Does nothing for the other rig modes: those go through applyPose.
   */
  setMouth: (cfg: Lipsync["sprite"] | undefined, weights: Record<number, number>) => void;
  dispose: () => void;
}

/**
 * Clone `source` so this placed object can be edited without changing the
 * library copy or other placed copies of the same model.
 */
export function createInstance(source: THREE.Object3D, clips: THREE.AnimationClip[] = []): ModelInstance {
  const root = cloneSkinned(source);
  const parts = collectParts(root);
  for (const { mesh } of parts.meshes) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  }

  // Give this instance its own materials (textures stay shared).
  const own = new Map<THREE.Material, Colored>();
  const base = new Map<Colored, { color?: THREE.Color; map: THREE.Texture | null | undefined }>();
  for (const p of parts.materials) {
    const m = p.mat.clone() as Colored;
    own.set(p.mat, m);
    p.mat = m;
    base.set(m, { color: m.color?.clone(), map: m.map });
  }
  const slots = new Map<THREE.Mesh, Colored[]>();
  for (const { mesh } of parts.meshes) {
    const list = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => own.get(m)!);
    slots.set(mesh, list);
    mesh.material = Array.isArray(mesh.material) ? list : list[0]!;
  }

  const baseRot = new Map(parts.bones.map((b) => [b.bone, b.bone.rotation.clone()]));
  const basePos = new Map(parts.bones.map((b) => [b.bone, b.bone.position.clone()]));
  const baseScl = new Map(parts.bones.map((b) => [b.bone, b.bone.scale.clone()]));
  const baseMorph = new Map(
    parts.meshes.filter((m) => m.mesh.morphTargetInfluences).map((m) => [m.mesh, [...m.mesh.morphTargetInfluences!]]),
  );
  const toons = new Map<Colored, THREE.MeshToonMaterial>();
  const toonOf = (m: Colored) => {
    let t = toons.get(m);
    if (!t) toons.set(m, (t = makeToon(m)));
    return t;
  };

  const applyPose: ModelInstance["applyPose"] = (state, clipNodes) => {
    const st = state ?? NO_STATE;
    for (const { mesh } of parts.meshes) {
      const dict = mesh.morphTargetDictionary;
      const infl = mesh.morphTargetInfluences;
      if (dict && infl) {
        for (const [name, i] of Object.entries(dict)) infl[i] = st.morphs[name] ?? baseMorph.get(mesh)?.[i] ?? 0;
      }
    }
    for (const { key, bone } of parts.bones) {
      const r = st.bones[key];
      if (clipNodes?.has(bone.name)) {
        // A clip is posing this bone: add the hand-made offset on top of the clip's pose.
        if (r) bone.rotation.set(bone.rotation.x + r[0], bone.rotation.y + r[1], bone.rotation.z + r[2]);
        continue;
      }
      const b0 = baseRot.get(bone)!;
      if (r) bone.rotation.set(b0.x + r[0], b0.y + r[1], b0.z + r[2]);
      else bone.rotation.copy(b0);
      if (!clipNodes) {
        bone.position.copy(basePos.get(bone)!);
        bone.scale.copy(baseScl.get(bone)!);
      }
    }
  };

  // ---- built-in animation clips ----
  const mixer = clips.length ? new THREE.AnimationMixer(root) : null;
  const clipByName = new Map(clips.map((c) => [c.name, c]));
  const nodesOf = new Map(
    clips.map((c) => [c.name, new Set(c.tracks.map((t) => THREE.PropertyBinding.parseTrackName(t.name).nodeName))]),
  );
  let playing: string | null = null;
  const playClip: ModelInstance["playClip"] = (name, time) => {
    if (!mixer) return null;
    const clip = name ? clipByName.get(name) : undefined;
    if (!clip) {
      if (playing) {
        mixer.stopAllAction();
        playing = null;
      }
      return null;
    }
    const action = mixer.clipAction(clip);
    if (playing !== name) {
      mixer.stopAllAction();
      action.reset().play();
      action.timeScale = 0; // we set the time ourselves: same picture for the same time, always
      playing = name;
    }
    action.time = time;
    mixer.update(0);
    return nodesOf.get(name!) ?? null;
  };

  // ---- drawn mouth ----
  let sprite: MouthSprite | null = null;
  let spriteKey = "";
  let lastWeights: Record<number, number> = {};
  const setMouth: ModelInstance["setMouth"] = (cfg, weights) => {
    lastWeights = weights;
    const bone = cfg ? parts.bones.find((b) => b.key === cfg.bone)?.bone : undefined;
    const key = cfg && bone ? JSON.stringify([cfg.bone, cfg.offset, cfg.size, cfg.color]) : "";
    if (key !== spriteKey) {
      sprite?.dispose();
      sprite = cfg && bone ? createMouthSprite(bone, cfg.offset, cfg.size, cfg.color) : null;
      spriteKey = key;
    }
    if (!sprite) return;
    let best = 0;
    let bw = 0.35; // below this the mouth stays at rest
    for (const [id, w] of Object.entries(weights)) {
      if (Number(id) !== 0 && w > bw) {
        bw = w;
        best = Number(id);
      }
    }
    sprite.show(best);
  };

  const apply: ModelInstance["apply"] = (state, getTexture) => {
    const st = state ?? NO_STATE;
    setMouth(st.lipsync?.mode === "sprite" ? st.lipsync.sprite : undefined, lastWeights);
    const hidden = new Set(st.hiddenMeshes);
    for (const { key, mesh } of parts.meshes) mesh.visible = !hidden.has(key);
    applyPose(state, null);

    // Per-material look, then point each mesh slot at the right variant.
    const active = new Map<Colored, Colored>();
    for (const p of parts.materials) {
      const orig = p.mat as Colored;
      const ov = st.materials[p.key] ?? {};
      const target = ov.toon ? toonOf(orig) : orig;
      const b = base.get(orig)!;
      if (target.color && b.color) target.color.set(ov.color ?? b.color);
      const tex = ov.textureAssetId ? getTexture(ov.textureAssetId) : undefined;
      const map = tex ?? b.map ?? null;
      if (target.map !== map) {
        target.map = map;
        target.needsUpdate = true;
      }
      active.set(orig, target);
    }
    for (const [mesh, list] of slots) {
      const shown = list.map((m) => active.get(m) ?? m);
      mesh.material = Array.isArray(mesh.material) ? shown : shown[0]!;
    }
  };

  const dispose = () => {
    sprite?.dispose();
    mixer?.stopAllAction();
    mixer?.uncacheRoot(root);
    for (const m of own.values()) m.dispose();
    for (const t of toons.values()) t.dispose();
  };

  return { root, parts, apply, applyPose, playClip, setMouth, dispose };
}
