import { create } from "zustand";

export type Workspace =
  | "scene"
  | "character"
  | "animation"
  | "voice"
  | "lipsync"
  | "captions"
  | "export"
  | "ai";

/** Which workspaces exist yet. Others are shown disabled with their phase. */
export const WORKSPACES: {
  id: Workspace;
  label: string;
  phase: number;
  ready: boolean;
}[] = [
  { id: "scene", label: "Scene", phase: 4, ready: true },
  { id: "character", label: "Character", phase: 3, ready: true },
  { id: "animation", label: "Animation", phase: 5, ready: true },
  { id: "voice", label: "Voice", phase: 6, ready: true },
  { id: "lipsync", label: "Lip Sync", phase: 7, ready: true },
  { id: "captions", label: "Subtitles", phase: 12, ready: true },
  { id: "export", label: "Export", phase: 8, ready: true },
  { id: "ai", label: "AI", phase: 10, ready: true },
];

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

interface UiState {
  workspace: Workspace;
  leftOpen: boolean;
  rightOpen: boolean;
  timelineOpen: boolean;
  leftWidth: number;
  rightWidth: number;
  timelineHeight: number;
  setWorkspace: (w: Workspace) => void;
  toggle: (panel: "left" | "right" | "timeline") => void;
  setLeftWidth: (n: number) => void;
  setRightWidth: (n: number) => void;
  setTimelineHeight: (n: number) => void;
}

export const useUi = create<UiState>((set) => ({
  workspace: "scene",
  leftOpen: true,
  rightOpen: true,
  timelineOpen: true,
  leftWidth: 260,
  rightWidth: 300,
  timelineHeight: 220,
  setWorkspace: (workspace) =>
    // Animating needs room for tracks.
    set((s) => ({ workspace, timelineHeight: (workspace === "animation" || workspace === "voice" || workspace === "lipsync" || workspace === "captions") ? Math.max(s.timelineHeight, 300) : s.timelineHeight })),
  toggle: (panel) =>
    set((s) =>
      panel === "left"
        ? { leftOpen: !s.leftOpen }
        : panel === "right"
          ? { rightOpen: !s.rightOpen }
          : { timelineOpen: !s.timelineOpen },
    ),
  setLeftWidth: (n) => set({ leftWidth: clamp(n, 180, 480) }),
  setRightWidth: (n) => set({ rightWidth: clamp(n, 220, 520) }),
  setTimelineHeight: (n) => set({ timelineHeight: clamp(n, 120, 520) }),
}));
