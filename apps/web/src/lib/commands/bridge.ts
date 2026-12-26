import { useAi, savePref } from "../../store/ai";
import { useProject } from "../../store/project";
import { captureViewport } from "./capture";
import { describeCommand, describeStudio, executeCommands, isDestructive, validateCommands } from "./execute";
import { exportAction, importFromBridge, libraryAction, projectAction } from "./actions";

/**
 * Connection to the local Claude bridge (apps/mcp). The bridge runs on this PC and only accepts connections from
 * this app's own address. Claude Desktop talks to the bridge; the bridge forwards requests here.
 * Everything Claude asks for goes through validateCommands + executeCommands: it cannot do anything the UI cannot.
 */

let ws: WebSocket | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let wanted = false;
let nextApproval = 0;

function ask(title: string, lines: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const id = ++nextApproval;
    const timer = setTimeout(() => {
      if (useAi.getState().pending?.id === id) useAi.getState().set({ pending: null });
      resolve(false);
    }, 120_000);
    // A newer request replaces an older one (the older one is denied).
    useAi.getState().pending?.resolve(false);
    useAi.getState().set({
      pending: {
        id,
        title,
        lines,
        resolve: (ok) => {
          clearTimeout(timer);
          useAi.getState().set({ pending: null });
          resolve(ok);
        },
      },
    });
  });
}

async function handle(op: string, payload: unknown): Promise<unknown> {
  const ai = useAi.getState();
  if (op === "state") return describeStudio();
  if (op === "screenshot") {
    const shot = captureViewport();
    if (!shot) throw new Error("The 3D viewport is not visible. Open a project in Cartoon Studio.");
    return shot;
  }
  if (op === "run") {
    if (!useProject.getState().project) throw new Error("No project is open. Open or create a project in Cartoon Studio first.");
    const raw = (payload as { commands?: unknown })?.commands;
    const { commands, errors } = validateCommands(raw);
    if (errors.length) {
      ai.addLog("claude", false, `Rejected: ${errors[0]}`);
      return { ok: false, applied: false, results: [], error: `Nothing was changed. ${errors.join(" | ")}` };
    }
    if (isDestructive(commands) || ai.askAlways) {
      const allowed = await ask(
        isDestructive(commands) ? "Claude wants to DELETE something" : "Claude wants to change your project",
        commands.slice(0, 12).map(describeCommand).concat(commands.length > 12 ? [`...and ${commands.length - 12} more`] : []),
      );
      if (!allowed) {
        ai.addLog("claude", false, "You denied a batch of changes.");
        return { ok: false, applied: false, results: [], error: "The user denied this change in the app. Nothing was changed. Ask what they want instead." };
      }
    }
    const report = executeCommands(commands);
    ai.addLog("claude", report.ok, report.ok ? `Applied ${commands.length} command(s) (Ctrl+Z undoes them all).` : report.error ?? "Failed");
    return report;
  }
  // Not editor commands: files, projects, library, export. Each is the same function a button calls.
  const doit = async (title: string, line: string, fn: () => Promise<unknown>) => {
    if (ai.askAlways && !(await ask(title, [line]))) {
      ai.addLog("claude", false, `You denied: ${line}`);
      throw new Error("The user denied this in the app. Nothing was changed.");
    }
    try {
      const r = await fn();
      ai.addLog("claude", true, line);
      return r;
    } catch (e) {
      ai.addLog("claude", false, `${line}: ${e instanceof Error ? e.message : String(e)}`);
      throw e;
    }
  };
  const p = payload as { name?: string; action?: string; quality?: string };
  if (op === "import") return doit("Claude wants to import a file", `Import ${p.name ?? "a file"}`, () => importFromBridge(payload));
  if (op === "project") {
    if (p.action === "list") return projectAction(payload);
    return doit("Claude wants to change the open project", `Project: ${p.action}${p.name ? ` "${p.name}"` : ""}`, () => projectAction(payload));
  }
  if (op === "library") {
    if (p.action === "list") return libraryAction(payload);
    return doit("Claude wants to use the library", `Library: ${p.action}${p.name ? ` "${p.name}"` : ""}`, () => libraryAction(payload));
  }
  if (op === "export") {
    if (p.action === "status" || p.action === "cancel") return exportAction(payload);
    return doit("Claude wants to render the video", `Export video (${p.quality ?? "current settings"})`, () => exportAction(payload));
  }
  throw new Error(`Unknown request: ${op}`);
}

function open() {
  if (!wanted) return;
  const { port } = useAi.getState();
  useAi.getState().set({ status: "connecting" });
  let sock: WebSocket;
  try {
    sock = new WebSocket(`ws://127.0.0.1:${port}`);
  } catch {
    schedule();
    return;
  }
  ws = sock;
  sock.onopen = () => {
    useAi.getState().set({ status: "connected" });
    sock.send(JSON.stringify({ hello: "cartoon-studio" }));
  };
  sock.onmessage = async (ev) => {
    let msg: { id?: number; op?: string; payload?: unknown };
    try {
      msg = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    if (typeof msg.id !== "number" || typeof msg.op !== "string") return;
    try {
      const result = await handle(msg.op, msg.payload);
      sock.send(JSON.stringify({ id: msg.id, ok: true, result }));
    } catch (e) {
      sock.send(JSON.stringify({ id: msg.id, ok: false, error: e instanceof Error ? e.message : String(e) }));
    }
  };
  sock.onclose = () => {
    if (ws === sock) ws = null;
    useAi.getState().set({ status: wanted ? "connecting" : "off" });
    schedule();
  };
  sock.onerror = () => sock.close();
}

function schedule() {
  clearTimeout(retry);
  if (wanted) retry = setTimeout(open, 3000);
}

export function setBridge(on: boolean) {
  wanted = on;
  useAi.getState().set({ bridgeOn: on });
  savePref("cartoon.ai.bridgeOn", on);
  clearTimeout(retry);
  if (on) {
    if (!ws) open();
  } else {
    ws?.close();
    ws = null;
    useAi.getState().pending?.resolve(false);
    useAi.getState().set({ status: "off" });
  }
}

export function setBridgePort(port: number) {
  useAi.getState().set({ port });
  savePref("cartoon.ai.port", port);
  if (wanted) {
    ws?.close();
    ws = null;
    clearTimeout(retry);
    open();
  }
}

/** Call once at startup: reconnects if the user left the bridge switched on. */
export function initBridge() {
  if (useAi.getState().bridgeOn) setBridge(true);
}
