import { create } from "zustand";
import type { ProjectSummary } from "../lib/fs/workspace";

export type WorkspaceStatus = "loading" | "none" | "needs-permission" | "ready";
export type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

interface WorkspaceState {
  status: WorkspaceStatus;
  root: FileSystemDirectoryHandle | null;
  projects: ProjectSummary[];

  /** Open project's folder. */
  currentDir: FileSystemDirectoryHandle | null;
  currentFolder: string | null;

  save: SaveState;
  saveError: string | null;
  lastSaved: number | null;

  busy: string | null; // long-running action label, shown in the UI
  notice: string | null; // non-fatal problems (e.g. missing asset files)
  error: string | null;

  patch: (p: Partial<WorkspaceState>) => void;
}

export const useWorkspace = create<WorkspaceState>((set) => ({
  status: "loading",
  root: null,
  projects: [],
  currentDir: null,
  currentFolder: null,
  save: "idle",
  saveError: null,
  lastSaved: null,
  busy: null,
  notice: null,
  error: null,
  patch: (p) => set(p),
}));
