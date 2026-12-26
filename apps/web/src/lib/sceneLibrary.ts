import { z } from "zod";
import { SceneSchema, type Scene } from "@cartoon/schema";
import { useLibrary, type LibraryEntry } from "../store/library";
import { useProject } from "../store/project";
import { useWorkspace } from "../store/workspace";
import { libraryDir, newEntryFolder, reuseOrImportModel, reuseOrImportTexture } from "./libraryShared";
import { readFile, writeFile } from "./fs/workspace";

type Dir = FileSystemDirectoryHandle;

/**
 * A saved scene = <workspace>/Library/Scenes/<name>/ with scene.json (objects, sky,
 * lighting, camera) plus copies of every model/texture it uses.
 */
const ManifestSchema = z.object({
  version: z.literal(1),
  name: z.string().min(1),
  scene: SceneSchema,
  assets: z.array(z.object({ id: z.string(), kind: z.enum(["model", "texture"]), file: z.string(), name: z.string() })).default([]),
  savedAt: z.string(),
});

const ws = () => useWorkspace.getState();
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const fail = (e: unknown) => ws().patch({ error: msg(e) });

export async function refreshSceneLibrary(): Promise<void> {
  const root = ws().root;
  if (!root) return useLibrary.getState().setSceneEntries([]);
  const out: LibraryEntry[] = [];
  try {
    const dir = await libraryDir(root, "Scenes", false);
    for await (const [folder, h] of dir.entries()) {
      if (h.kind !== "directory") continue;
      try {
        const m = ManifestSchema.parse(JSON.parse(await (await readFile(h as Dir, "scene.json")).text()));
        out.push({ folder, name: m.name, savedAt: m.savedAt });
      } catch {
        out.push({ folder, name: folder, savedAt: "", problem: "scene.json is missing or damaged" });
      }
    }
  } catch {
    /* no Library/Scenes yet */
  }
  useLibrary.getState().setSceneEntries(out.sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
}

export async function saveSceneToLibrary(sceneId: string, rawName: string): Promise<void> {
  const root = ws().root;
  const projectDir = ws().currentDir;
  const project = useProject.getState().project;
  const scene = project?.scenes.find((s) => s.id === sceneId);
  const name = rawName.trim();
  if (!root || !projectDir || !project || !scene) return;
  if (!name) return fail("Enter a name for the scene.");

  ws().patch({ busy: "Saving scene to library…", error: null });
  try {
    // Every asset this scene needs.
    const ids = new Set<string>();
    for (const o of scene.objects) {
      if (o.assetId) ids.add(o.assetId);
      for (const m of Object.values(o.character?.materials ?? {})) if (m.textureAssetId) ids.add(m.textureAssetId);
    }
    if (scene.environment.background.imageAssetId) ids.add(scene.environment.background.imageAssetId);

    const { dir } = await newEntryFolder(await libraryDir(root, "Scenes", true), name, "Scene");
    const assets: { id: string; kind: "model" | "texture"; file: string; name: string }[] = [];
    for (const id of ids) {
      const a = project.assets.find((x) => x.id === id);
      if (!a || (a.kind !== "model" && a.kind !== "texture")) continue;
      const base = a.path.split("/").pop()!;
      const file = `assets/${id.slice(0, 8)}_${base}`;
      await writeFile(dir, file, await readFile(projectDir, a.path));
      assets.push({ id, kind: a.kind, file, name: base });
    }
    const manifest = { version: 1 as const, name, scene, assets, savedAt: new Date().toISOString() };
    await writeFile(dir, "scene.json", JSON.stringify(manifest, null, 2));
    await refreshSceneLibrary();
  } catch (e) {
    fail(e);
  } finally {
    ws().patch({ busy: null });
  }
}

export async function placeSceneFromLibrary(folder: string): Promise<void> {
  const root = ws().root;
  if (!root || !ws().currentDir) return;
  ws().patch({ busy: "Adding scene…", error: null, notice: null });
  try {
    const dir = await (await libraryDir(root, "Scenes", false)).getDirectoryHandle(folder);
    const m = ManifestSchema.parse(JSON.parse(await (await readFile(dir, "scene.json")).text()));

    const idMap = new Map<string, string>();
    const problems: string[] = [];
    for (const a of m.assets) {
      try {
        const blob = await readFile(dir, a.file);
        if (a.kind === "model") {
          idMap.set(a.id, (await reuseOrImportModel(blob, a.name.replace(/\.[^.]+$/, ""), a.name.split(".").pop()!)).id);
        } else {
          const id = await reuseOrImportTexture(blob, a.name);
          if (id) idMap.set(a.id, id);
        }
      } catch (e) {
        problems.push(`${a.name}: ${msg(e)}`);
      }
    }

    // Objects get new ids; their animation must follow them.
    const kept = m.scene.objects.filter((o) => !o.assetId || idMap.has(o.assetId));
    const objIds = new Map(kept.map((o) => [o.id, crypto.randomUUID()]));
    const remap = (id: string) => (id === "camera" ? id : objIds.get(id));
    const objects = kept
      .map((o) => ({
        ...o,
        id: objIds.get(o.id)!,
        assetId: o.assetId ? idMap.get(o.assetId) : undefined,
        character: o.character && {
          ...o.character,
          materials: Object.fromEntries(
            Object.entries(o.character.materials).map(([k, v]) => [
              k,
              { ...v, textureAssetId: v.textureAssetId ? idMap.get(v.textureAssetId) : undefined },
            ]),
          ),
        },
      }));
    const bg = m.scene.environment.background;
    const scene: Scene = SceneSchema.parse({
      ...m.scene,
      id: crypto.randomUUID(),
      objects,
      tracks: m.scene.tracks.filter((t) => remap(t.object)).map((t) => ({ ...t, id: crypto.randomUUID(), object: remap(t.object)! })),
      clips: m.scene.clips.filter((c) => remap(c.object)).map((c) => ({ ...c, id: crypto.randomUUID(), object: remap(c.object)! })),
      // Audio belongs to the project that recorded it, so it is not carried through the library.
      audioTracks: [],
      audioClips: [],
      environment: {
        ...m.scene.environment,
        background: { ...bg, imageAssetId: bg.imageAssetId ? idMap.get(bg.imageAssetId) : undefined },
      },
    });
    useProject.getState().addSceneFull(scene);
    if (problems.length) ws().patch({ notice: `Some parts of the scene could not be added:\n${problems.join("\n")}` });
  } catch (e) {
    fail(e);
  } finally {
    ws().patch({ busy: null });
  }
}
