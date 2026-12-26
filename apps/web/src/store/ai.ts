import { create } from "zustand";

export type BridgeStatus = "off" | "connecting" | "connected";

export interface AiLogEntry {
  id: number;
  time: number;
  source: "claude" | "paste";
  ok: boolean;
  text: string;
}

export interface PendingApproval {
  id: number;
  title: string;
  lines: string[];
  resolve: (allowed: boolean) => void;
}

interface AiState {
  /** User switch: should the app try to reach the Claude Desktop bridge? */
  bridgeOn: boolean;
  status: BridgeStatus;
  port: number;
  /** Ask before every batch from Claude, not only before deletes. */
  askAlways: boolean;
  log: AiLogEntry[];
  pending: PendingApproval | null;
  set: (p: Partial<Pick<AiState, "bridgeOn" | "status" | "port" | "askAlways" | "pending">>) => void;
  addLog: (source: AiLogEntry["source"], ok: boolean, text: string) => void;
}

const read = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v === null ? d : (JSON.parse(v) as T);
  } catch {
    return d;
  }
};
export const savePref = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* private mode: ignore */
  }
};

let n = 0;
export const useAi = create<AiState>((set) => ({
  bridgeOn: read("cartoon.ai.bridgeOn", false),
  status: "off",
  port: read("cartoon.ai.port", 7788),
  askAlways: read("cartoon.ai.askAlways", false),
  log: [],
  pending: null,
  set: (p) => set(p),
  addLog: (source, ok, text) =>
    set((s) => ({ log: [{ id: ++n, time: Date.now(), source, ok, text }, ...s.log].slice(0, 60) })),
}));
