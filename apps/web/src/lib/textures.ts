import * as THREE from "three";

/** Runtime texture cache for texture assets (files live in the project's Textures/ folder). */
const cache = new Map<string, THREE.Texture>();
export const getTexture = (id: string) => cache.get(id);

export const MAX_TEXTURE_BYTES = 20 * 1024 * 1024;

export function validateTextureFile(file: File): string | null {
  if (!/\.(png|jpe?g|webp)$/i.test(file.name)) return `${file.name}: only PNG, JPG or WebP images are supported.`;
  if (file.size === 0) return `${file.name}: file is empty.`;
  if (file.size > MAX_TEXTURE_BYTES) return `${file.name}: too large (max 20 MB).`;
  return null;
}

export async function loadTexture(id: string, blob: Blob): Promise<void> {
  const url = URL.createObjectURL(blob);
  try {
    const tex = await new THREE.TextureLoader().loadAsync(url);
    tex.flipY = false; // glTF convention
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    cache.get(id)?.dispose();
    cache.set(id, tex);
  } catch {
    throw new Error("This image could not be decoded. It may be damaged.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
