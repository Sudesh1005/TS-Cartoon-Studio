import { create } from "zustand";
import type { StageApi } from "../components/export/RenderStage";
import type { ExportProgress } from "../lib/render/exporter";

export interface ExportResultInfo {
  url: string;
  name: string;
  bytes: number;
  seconds: number;
  audioCodec: string;
  videoCodec: string;
  path: string | null;
  tookSeconds: number;
}

interface JobState {
  running: boolean;
  progress: ExportProgress | null;
  /** Set while exporting: the invisible 3D stage is mounted at this size. */
  stageSize: { width: number; height: number } | null;
  stage: StageApi | null;
  abort: AbortController | null;
  result: ExportResultInfo | null;
  error: string | null;
  patch: (p: Partial<Omit<JobState, "patch">>) => void;
}

export const useExportJob = create<JobState>((set) => ({
  running: false,
  progress: null,
  stageSize: null,
  stage: null,
  abort: null,
  result: null,
  error: null,
  patch: (p) => set(p),
}));
