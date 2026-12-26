import { create } from "zustand";

export interface LibraryEntry {
  folder: string;
  name: string;
  savedAt: string;
  problem?: string;
}

interface LibraryState {
  entries: LibraryEntry[];
  sceneEntries: LibraryEntry[];
  setEntries: (e: LibraryEntry[]) => void;
  setSceneEntries: (e: LibraryEntry[]) => void;
}

/** Characters saved in <workspace>/Library/Characters, reusable by every project. */
export const useLibrary = create<LibraryState>((set) => ({
  entries: [],
  sceneEntries: [],
  setEntries: (entries) => set({ entries }),
  setSceneEntries: (sceneEntries) => set({ sceneEntries }),
}));
