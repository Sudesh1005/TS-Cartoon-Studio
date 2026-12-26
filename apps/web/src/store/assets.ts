import { create } from "zustand";
import type { ModelInfo } from "../lib/models";

interface AssetsState {
  models: ModelInfo[];
  textures: { id: string; name: string }[];
  importing: { name: string; progress: number } | null;
  error: string | null;
  setImporting: (v: { name: string; progress: number } | null) => void;
  addModel: (m: ModelInfo) => void;
  removeModel: (id: string) => void;
  setModels: (m: ModelInfo[]) => void;
  setTextures: (t: { id: string; name: string }[]) => void;
  addTexture: (t: { id: string; name: string }) => void;
  setError: (e: string | null) => void;
}

/**
 * Runtime list of models available in the open project. The files themselves
 * live in the project folder (see lib/projectIO.ts); parsed copies are in memory.
 */
export const useAssets = create<AssetsState>((set) => ({
  models: [],
  textures: [],
  importing: null,
  error: null,
  setImporting: (importing) => set({ importing }),
  addModel: (m) => set((s) => ({ models: [...s.models, m] })),
  removeModel: (id) => set((s) => ({ models: s.models.filter((m) => m.id !== id) })),
  setModels: (models) => set({ models }),
  setTextures: (textures) => set({ textures }),
  addTexture: (t) => set((s) => ({ textures: [...s.textures, t] })),
  setError: (error) => set({ error }),
}));
