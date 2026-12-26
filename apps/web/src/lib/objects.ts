import type { CharacterState, PrimitiveKind, PropKind, SceneObject } from "@cartoon/schema";
import { useEditor } from "../store/editor";
import { useProject } from "../store/project";
import type { ModelInfo } from "./models";
import { PROP_LABEL, makeProp } from "./presets";

const LABEL: Record<PrimitiveKind, string> = {
  box: "Box",
  sphere: "Sphere",
  cylinder: "Cylinder",
  cone: "Cone",
  plane: "Plane",
};

/** Primitives sit on the ground (y = half height) so they don't clip it. */
const REST_Y: Record<PrimitiveKind, number> = { box: 0.5, sphere: 0.5, cylinder: 0.5, cone: 0.5, plane: 0 };

function uniqueName(base: string, existing: SceneObject[]): string {
  const n = existing.filter((o) => o.name === base || o.name.startsWith(`${base} `)).length;
  return n === 0 ? base : `${base} ${n + 1}`;
}

function currentObjects(): SceneObject[] {
  const { project, activeSceneId } = useProject.getState();
  return project?.scenes.find((s) => s.id === activeSceneId)?.objects ?? [];
}

export function addPrimitive(kind: PrimitiveKind): void {
  const obj: SceneObject = {
    id: crypto.randomUUID(),
    name: uniqueName(LABEL[kind], currentObjects()),
    kind: "primitive",
    primitive: kind,
    position: [0, REST_Y[kind], 0],
    rotation: kind === "plane" ? [-Math.PI / 2, 0, 0] : [0, 0, 0],
    scale: kind === "plane" ? [4, 4, 1] : [1, 1, 1],
    color: "#cfd3dc",
    visible: true,
  };
  useProject.getState().addObject(obj);
  useEditor.getState().select(obj.id);
}

export function addProp(kind: PropKind): void {
  const obj = makeProp(kind, 0, 0, { name: uniqueName(PROP_LABEL[kind], currentObjects()) });
  useProject.getState().addObject(obj);
  useEditor.getState().select(obj.id);
}

export function addModelToScene(
  model: ModelInfo,
  opts: { character?: CharacterState; scale?: [number, number, number]; name?: string } = {},
): void {
  const s = model.fitScale;
  const obj: SceneObject = {
    id: crypto.randomUUID(),
    name: uniqueName(opts.name ?? model.name, currentObjects()),
    kind: "model",
    assetId: model.id,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: opts.scale ?? [s, s, s],
    color: "#ffffff",
    visible: true,
    ...(opts.character ? { character: opts.character } : {}),
  };
  useProject.getState().addObject(obj);
  useEditor.getState().select(obj.id);
}

export function deleteSelected(): void {
  const id = useEditor.getState().selectedId;
  if (!id) return;
  useProject.getState().removeObject(id);
  useEditor.getState().select(null);
}

export function duplicateSelected(): void {
  const id = useEditor.getState().selectedId;
  if (!id) return;
  const copy = useProject.getState().duplicateObject(id);
  if (copy) useEditor.getState().select(copy);
}
