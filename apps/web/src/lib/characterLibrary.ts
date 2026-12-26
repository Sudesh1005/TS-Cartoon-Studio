import { z } from "zod";
import { CharacterStateSchema, Vec3Schema, type CharacterState } from "@cartoon/schema";
import { useAssets } from "../store/assets";
import { useLibrary, type LibraryEntry } from "../store/library";
import { useProject } from "../store/project";
import { useWorkspace } from "../store/workspace";
import { addModelToScene } from "./objects";
import { libraryDir, newEntryFolder, reuseOrImportModel, reuseOrImportTexture } from "./libraryShared";
import { readFile, writeFile } from "./fs/workspace";

type Dir = FileSystemDirectoryHandle;

/**
 * A saved character = a folder in <workspace>/Library/Characters/<name>/ with the
 * model file, any textures it uses, and character.json (its look). Every project
 * in the workspace can place it.
 */
const ManifestSchema = z.object({
  version: z.literal(1),
  name: z.string().min(1),
  model: z.object({ file: z.string(), name: z.string() }),
  textures: z.array(z.object({ id: z.string(), file: z.string(), name: z.string() })).default([]),
  character: CharacterStateSchema,
  scale: Vec3Schema,
  savedAt: z.string(),
});

const ws = () => useWorkspace.getState();
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const fail = (e: unknown) => ws().patch({ error: msg(e) });

export async function refreshLibrary(): Promise<void> {
  const root = ws().root;
  if (!root) return useLibrary.getState().setEntries([]);
  const out: LibraryEntry[] = [];
  try {
    const dir = await libraryDir(root, "Characters", false);
    for await (const [folder, h] of dir.entries()) {
      if (h.kind !== "directory") continue;
      try {
        const m = ManifestSchema.parse(JSON.parse(await (await readFile(h as Dir, "character.json")).text()));
        out.push({ folder, name: m.name, savedAt: m.savedAt });
      } catch {
        out.push({ folder, name: folder, savedAt: "", problem: "character.json is missing or damaged" });
      }
    }
  } catch {
    /* no Library folder yet */
  }
  useLibrary.getState().setEntries(out.sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
}

export async function saveToLibrary(objectId: string, rawName: string): Promise<void> {
  const root = ws().root;
  const projectDir = ws().currentDir;
  const { project, activeSceneId } = useProject.getState();
  const obj = project?.scenes.find((s) => s.id === activeSceneId)?.objects.find((o) => o.id === objectId);
  const asset = project?.assets.find((a) => a.id === obj?.assetId);
  if (!root || !projectDir || !project || !obj || !asset) return fail("Select a placed model first.");
  const name = rawName.trim();
  if (!name) return fail("Enter a name for the character.");

  ws().patch({ busy: "Saving to library…", error: null });
  try {
    const lib = await libraryDir(root, "Characters", true);
    const { dir } = await newEntryFolder(lib, name, "Character");

    const ext = asset.path.split(".").pop()!.toLowerCase();
    const modelFile = `model.${ext}`;
    await writeFile(dir, modelFile, await readFile(projectDir, asset.path));

    const character: CharacterState = obj.character ?? { morphs: {}, bones: {}, materials: {}, hiddenMeshes: [] };
    const textures: { id: string; file: string; name: string }[] = [];
    const texIds = new Set(Object.values(character.materials).map((m) => m.textureAssetId).filter((x): x is string => !!x));
    for (const id of texIds) {
      const a = project.assets.find((x) => x.id === id);
      if (!a) continue;
      const file = `textures/${id.slice(0, 8)}_${a.path.split("/").pop()}`;
      await writeFile(dir, file, await readFile(projectDir, a.path));
      textures.push({ id, file, name: a.path.split("/").pop()! });
    }

    const manifest = {
      version: 1 as const,
      name,
      model: { file: modelFile, name: asset.path.split("/").pop()!.replace(/\.[^.]+$/, "") },
      textures,
      character,
      scale: obj.scale,
      savedAt: new Date().toISOString(),
    };
    await writeFile(dir, "character.json", JSON.stringify(manifest, null, 2));
    await refreshLibrary();
  } catch (e) {
    fail(e);
  } finally {
    ws().patch({ busy: null });
  }
}

export async function placeFromLibrary(folder: string): Promise<void> {
  const root = ws().root;
  if (!root || !ws().currentDir) return;
  ws().patch({ busy: "Adding character…", error: null });
  try {
    const dir = await (await libraryDir(root, "Characters", false)).getDirectoryHandle(folder);
    const m = ManifestSchema.parse(JSON.parse(await (await readFile(dir, "character.json")).text()));

    // Model + textures: reuse the copies already in this project when identical.
    const info = await reuseOrImportModel(await readFile(dir, m.model.file), m.model.name, m.model.file.split(".").pop()!);
    const idMap = new Map<string, string>();
    for (const t of m.textures) {
      const id = await reuseOrImportTexture(await readFile(dir, t.file), t.name);
      if (id) idMap.set(t.id, id);
    }
    const character: CharacterState = {
      ...m.character,
      materials: Object.fromEntries(
        Object.entries(m.character.materials).map(([k, v]) => [
          k,
          { ...v, textureAssetId: v.textureAssetId ? idMap.get(v.textureAssetId) : undefined },
        ]),
      ),
    };
    addModelToScene(info, { character, scale: m.scale, name: m.name });
  } catch (e) {
    fail(e);
  } finally {
    ws().patch({ busy: null });
  }
}
