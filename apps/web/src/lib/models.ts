import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { collectParts } from "./modelParts";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/** Parsed GLTFs live outside React state (they are big, non-serializable). */
const cache = new Map<string, GLTF>();
export const getGltf = (id: string) => cache.get(id);

export interface ModelInfo {
  id: string;
  name: string;
  bytes: number;
  meshes: number;
  bones: number;
  morphTargets: string[];
  animations: string[];
  /** Length in seconds of each built-in clip. */
  clipDurations: Record<string, number>;
  /** Editable part keys (same keys used by CharacterState). */
  meshNames: string[];
  materials: { key: string; color: string | null; textured: boolean }[];
  boneNames: string[];
  /** Height of the base shape in model units. */
  height: number;
  /** Scale to apply so the model is ~2 units tall when first placed. */
  fitScale: number;
}

export const MAX_MODEL_BYTES = 200 * 1024 * 1024;

export function validateModelFile(file: File): string | null {
  const ext = file.name.split(".").pop()?.toLowerCase();
  // .vrm (VRoid / VRM avatars) is a normal .glb inside; the extra VRM data is ignored.
  if (ext !== "glb" && ext !== "gltf" && ext !== "vrm") return `${file.name}: only .glb, .gltf or .vrm files are supported.`;
  if (file.size === 0) return `${file.name}: file is empty.`;
  if (file.size > MAX_MODEL_BYTES)
    return `${file.name}: too large (${(file.size / 1048576).toFixed(0)} MB, max 200 MB).`;
  return null;
}

function readWithProgress(file: File, onProgress: (f: number) => void): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(new Error(`Could not read ${file.name}`));
    r.readAsArrayBuffer(file);
  });
}

/**
 * Height of the model's base shape. Box3.setFromObject also stretches the box
 * by every morph target (facial blendshapes etc.), which would make characters
 * look taller than they are, so we measure the raw vertex positions instead.
 */
function baseHeight(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let min = Infinity;
  let max = -Infinity;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const pos = mesh.isMesh ? mesh.geometry.attributes.position : undefined;
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      const y = v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).y;
      if (y < min) min = y;
      if (y > max) max = y;
    }
  });
  return max - min;
}

export function evictGltf(id: string): void {
  cache.delete(id);
}

/** Read + parse + inspect a model file picked by the user. */
export async function importModel(
  file: File,
  onProgress: (fraction: number) => void,
): Promise<{ info: ModelInfo }> {
  const err = validateModelFile(file);
  if (err) throw new Error(err);
  const buffer = await readWithProgress(file, (f) => onProgress(f * 0.8));
  const info = await parseModelBuffer(buffer, file.name, { bytes: file.size });
  onProgress(1);
  return { info };
}

/** Parse + inspect a model already in memory. Throws an Error with a readable message. */
export async function parseModelBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  opts: { id?: string; bytes?: number } = {},
): Promise<ModelInfo> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  let gltf: GLTF;
  try {
    gltf = await loader.parseAsync(buffer, "");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/draco/i.test(msg)) throw new Error(`${fileName}: Draco-compressed models are not supported yet. Re-export without Draco.`);
    if (/Failed to load buffer|external/i.test(msg))
      throw new Error(`${fileName}: this .gltf uses external files. Use a single .glb file instead.`);
    throw new Error(`${fileName}: not a valid GLB/GLTF (${msg}).`);
  }

  const parts = collectParts(gltf.scene);
  const morphs = new Set<string>();
  for (const { mesh } of parts.meshes) Object.keys(mesh.morphTargetDictionary ?? {}).forEach((k) => morphs.add(k));

  const height = baseHeight(gltf.scene);
  const fitScale = height > 0 && Number.isFinite(height) && (height < 0.2 || height > 20) ? 2 / height : 1;

  const id = opts.id ?? crypto.randomUUID();
  cache.set(id, gltf);

  return {
    id,
    name: fileName.replace(/\.(glb|gltf)$/i, ""),
    bytes: opts.bytes ?? buffer.byteLength,
    meshes: parts.meshes.length,
    bones: parts.bones.length,
    morphTargets: [...morphs],
    animations: gltf.animations.map((a) => a.name || "(unnamed)"),
    clipDurations: Object.fromEntries(gltf.animations.map((a) => [a.name || "(unnamed)", a.duration])),
    meshNames: parts.meshes.map((x) => x.key),
    materials: parts.materials.map((x) => {
      const mat = x.mat as THREE.Material & { color?: THREE.Color; map?: THREE.Texture | null };
      return { key: x.key, color: mat.color ? `#${mat.color.getHexString()}` : null, textured: !!mat.map };
    }),
    boneNames: parts.bones.map((x) => x.key),
    height,
    fitScale,
  };
}
