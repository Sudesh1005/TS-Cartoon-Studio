import { createContext, useContext } from "react";
import type * as THREE from "three";
import type { ModelInstance } from "../modelParts";

/**
 * Live three.js objects for scene objects, so the animation driver can move them
 * directly (60 times a second) without re-rendering React.
 * Each 3D view (the editor viewport, the export stage) has its own registry, so two views
 * showing the same scene never fight over the same objects.
 */
export interface Handle {
  group?: THREE.Group;
  instance?: ModelInstance;
}

export type Registry = Map<string, Handle>;

/** The editor viewport's registry. */
export const handles: Registry = new Map();

export const RegistryContext = createContext<Registry>(handles);
export const useRegistry = () => useContext(RegistryContext);

function entry(reg: Registry, id: string): Handle {
  let h = reg.get(id);
  if (!h) reg.set(id, (h = {}));
  return h;
}

export function registerGroup(reg: Registry, id: string, g: THREE.Group | null): void {
  if (g) entry(reg, id).group = g;
  else {
    const h = reg.get(id);
    if (h) {
      delete h.group;
      if (!h.instance) reg.delete(id);
    }
  }
}

export function registerInstance(reg: Registry, id: string, inst: ModelInstance | null): void {
  if (inst) entry(reg, id).instance = inst;
  else {
    const h = reg.get(id);
    if (h) {
      delete h.instance;
      if (!h.group) reg.delete(id);
    }
  }
}
