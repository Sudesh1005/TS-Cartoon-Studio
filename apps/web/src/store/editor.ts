import { create } from "zustand";

export type TransformMode = "translate" | "rotate" | "scale";

interface EditorState {
  selectedId: string | null;
  mode: TransformMode;
  /** Time the gizmo was last released; stops that click from deselecting. */
  gizmoReleasedAt: number;
  /** Increments to ask the viewport to frame the selected object. */
  focusTick: number;
  requestFocus: () => void;
  /** Auto-key: edits to position/rotation/scale/expressions/pose become keyframes. */
  autoKey: boolean;
  toggleAutoKey: () => void;
  selectedKey: { trackId: string; t: number } | null;
  selectedClipId: string | null;
  /** Lip-sync: show this mouth shape on an object without keyframing it (palette click). */
  previewViseme: { objectId: string; viseme: number } | null;
  setPreviewViseme: (v: { objectId: string; viseme: number } | null) => void;
  /** Selected audio clips (Shift+click adds). */
  selectedAudio: string[];
  selectAudio: (id: string | null, additive?: boolean) => void;
  selectKey: (k: { trackId: string; t: number } | null) => void;
  selectClip: (id: string | null) => void;
  snap: boolean;
  showGrid: boolean;
  toggleSnap: () => void;
  toggleGrid: () => void;
  /** Ask the viewport to save its view as the scene camera, or fly to the saved one. */
  cameraCmd: { kind: "save" | "go" | "key" | null; tick: number };
  sendCameraCmd: (kind: "save" | "go" | "key") => void;
  select: (id: string | null) => void;
  setMode: (m: TransformMode) => void;
  markGizmoReleased: () => void;
}

export const useEditor = create<EditorState>((set) => ({
  selectedId: null,
  mode: "translate",
  gizmoReleasedAt: 0,
  focusTick: 0,
  requestFocus: () => set((s) => ({ focusTick: s.focusTick + 1 })),
  autoKey: false,
  toggleAutoKey: () => set((s) => ({ autoKey: !s.autoKey })),
  selectedKey: null,
  selectedClipId: null,
  previewViseme: null,
  setPreviewViseme: (previewViseme) => set({ previewViseme }),
  selectedAudio: [],
  selectAudio: (id, additive = false) =>
    set((s) => ({
      selectedAudio: id === null ? [] : additive ? (s.selectedAudio.includes(id) ? s.selectedAudio.filter((x) => x !== id) : [...s.selectedAudio, id]) : [id],
      selectedKey: null,
      selectedClipId: null,
    })),
  selectKey: (selectedKey) => set({ selectedKey, selectedClipId: null }),
  selectClip: (selectedClipId) => set({ selectedClipId, selectedKey: null }),
  snap: false,
  showGrid: true,
  toggleSnap: () => set((s) => ({ snap: !s.snap })),
  toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),
  cameraCmd: { kind: null, tick: 0 },
  sendCameraCmd: (kind) => set((s) => ({ cameraCmd: { kind, tick: s.cameraCmd.tick + 1 } })),
  select: (selectedId) => set({ selectedId }),
  setMode: (mode) => set({ mode }),
  markGizmoReleased: () => set({ gizmoReleasedAt: Date.now() }),
}));
