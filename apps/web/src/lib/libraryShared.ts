import { useAssets } from "../store/assets";
import { useProject } from "../store/project";
import { useWorkspace } from "../store/workspace";
import { importModelsIntoProject, importTextureIntoProject } from "./projectIO";
import { readFile, sanitizeName } from "./fs/workspace";
import type { ModelInfo } from "./models";

type Dir = FileSystemDirectoryHandle;

export type LibraryKind = "Characters" | "Scenes";

/** <workspace>/Library/<kind>/ */
export async function libraryDir(root: Dir, kind: LibraryKind, create: boolean): Promise<Dir> {
  const lib = await root.getDirectoryHandle("Library", { create });
  return lib.getDirectoryHandle(kind, { create });
}

/** Create a new, uniquely named sub-folder (Name, Name_2, ...). */
export async function newEntryFolder(lib: Dir, name: string, fallback: string): Promise<{ dir: Dir; folder: string }> {
  const base = sanitizeName(name, fallback);
  let folder = base;
  for (let n = 2; ; n++) {
    try {
      await lib.getDirectoryHandle(folder);
      folder = `${base}_${n}`;
    } catch {
      break;
    }
  }
  return { dir: await lib.getDirectoryHandle(folder, { create: true }), folder };
}

/** Use the model already in this project if it is the same file, otherwise import it. */
export async function reuseOrImportModel(blob: Blob, name: string, ext: string): Promise<ModelInfo> {
  const existing = useAssets.getState().models.find((x) => x.name === name && x.bytes === blob.size);
  if (existing) return existing;
  const [info] = await importModelsIntoProject([new File([blob], `${name}.${ext}`)]);
  if (!info) throw new Error(useAssets.getState().error ?? `The model "${name}" could not be loaded.`);
  return info;
}

/** Same idea for textures. Returns the asset id in the open project. */
export async function reuseOrImportTexture(blob: Blob, fileName: string): Promise<string | null> {
  const stem = sanitizeName(fileName.replace(/\.[^.]+$/, ""), "texture");
  const ext = fileName.split(".").pop();
  const dir = useWorkspace.getState().currentDir;
  const existing = useProject
    .getState()
    .project?.assets.find((a) => a.kind === "texture" && a.path.endsWith(`/${stem}.${ext}`));
  if (existing && dir) {
    try {
      if ((await readFile(dir, existing.path)).size === blob.size) return existing.id;
    } catch {
      /* fall through and import */
    }
  }
  return importTextureIntoProject(new File([blob], fileName));
}
