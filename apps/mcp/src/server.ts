import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { WebSocketServer, WebSocket } from "ws";
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";
import { COMMAND_REFERENCE, MAX_COMMANDS } from "@cartoon/schema/commands";

/**
 * Cartoon Studio MCP bridge.
 *
 *   Claude Desktop --stdio--> this process --WebSocket (127.0.0.1 only)--> Cartoon Studio tab in Chrome
 *
 * This process does not edit anything itself: it forwards a few safe requests (read state, take a picture, run a
 * command batch) to the open app, which validates every command again and applies it with its own undoable actions.
 * stdout belongs to the MCP protocol, so all logging goes to stderr.
 */

const PORT = Number(process.env.CARTOON_MCP_PORT ?? 7788);
const ORIGINS = new Set(
  [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    // The author's GitHub Pages site (https://sudesh1005.github.io/TS-Cartoon-Studio/). Forks: use CARTOON_ORIGINS.
    "https://sudesh1005.github.io",
    ...(process.env.CARTOON_ORIGINS ?? "").split(","),
  ]
    .map((s) => s.trim())
    .filter(Boolean),
);

const log = (...a: unknown[]) => console.error("[cartoon-mcp]", ...a);

/* ----------------------------- bridge to the browser ----------------------------- */
/*
 * Several MCP processes can run at once (Claude Desktop starts one per chat/session, Claude Code starts its own).
 * Only one of them can own the port. The owner talks to the browser tab; every other process becomes a RELAY:
 * it connects to the owner (from this PC, with no Origin header, which a web page can never do) and forwards its
 * requests. If the owner exits, a relay takes over the port.
 */

let client: WebSocket | null = null; // the browser tab (owner only)
let nextId = 1;
type Waiter = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };
const waiting = new Map<number, Waiter>();
let mode: "starting" | "owner" | "relay" | "failed" = "starting";
let failReason = "";
let owner: WebSocketServer | null = null;
let upstream: WebSocket | null = null; // relay -> owner
const relayWaiting = new Map<number, Waiter>();

const NOT_CONNECTED =
  "Cartoon Studio is not connected. Ask the user to: (1) open TS Cartoon Studio in Chrome (http://localhost:5173), (2) open a project, (3) go to the AI tab and switch on 'Let Claude Desktop connect to this app'.";

/** Owner: ask the browser tab. */
function askBrowser(op: string, payload: unknown, timeoutMs: number): Promise<unknown> {
  if (!client || client.readyState !== WebSocket.OPEN) return Promise.reject(new Error(NOT_CONNECTED));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      reject(new Error(`No answer from Cartoon Studio within ${Math.round(timeoutMs / 1000)}s. Is the tab open and not waiting for the user to click Allow?`));
    }, timeoutMs);
    waiting.set(id, { resolve, reject, timer });
    client!.send(JSON.stringify({ id, op, payload }));
  });
}

/** Relay: ask the owner process, which asks the browser. */
async function askOwner(op: string, payload: unknown, timeoutMs: number): Promise<unknown> {
  // Just started: wait (briefly) for the connection to the main bridge.
  if (upstream && upstream.readyState === WebSocket.CONNECTING) {
    const u = upstream;
    await new Promise<void>((res) => {
      const t = setTimeout(res, 5000);
      u.once("open", () => { clearTimeout(t); res(); });
      u.once("close", () => { clearTimeout(t); res(); });
    });
  }
  if (!upstream || upstream.readyState !== WebSocket.OPEN) throw new Error("The Cartoon Studio bridge is restarting. Try again in a few seconds.");
  const rid = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      relayWaiting.delete(rid);
      reject(new Error("The bridge did not answer in time."));
    }, timeoutMs + 5000);
    relayWaiting.set(rid, { resolve, reject, timer });
    upstream!.send(JSON.stringify({ rid, op, payload, timeoutMs }));
  });
}

function ask(op: string, payload?: unknown, timeoutMs = 20_000): Promise<unknown> {
  if (mode === "owner") return askBrowser(op, payload, timeoutMs);
  if (mode === "relay") return askOwner(op, payload, timeoutMs);
  if (mode === "failed") return Promise.reject(new Error(failReason));
  return Promise.reject(new Error("The bridge is still starting. Try again in a moment."));
}

function becomeOwner(wss: WebSocketServer) {
  owner = wss;
  mode = "owner";
  log(`ready; waiting for Cartoon Studio on ws://127.0.0.1:${PORT}`);

  wss.on("connection", (ws, req) => {
    if (!req.headers.origin) {
      // Another bridge process on this PC (browsers always send an Origin). It may only forward requests.
      ws.on("message", async (data) => {
        let m: { rid?: number; op?: string; payload?: unknown; timeoutMs?: number };
        try {
          m = JSON.parse(data.toString());
        } catch {
          return;
        }
        if (typeof m.rid !== "number" || typeof m.op !== "string") return;
        try {
          const result = await askBrowser(m.op, m.payload, Math.min(Math.max(m.timeoutMs ?? 20_000, 1000), 300_000));
          ws.send(JSON.stringify({ rid: m.rid, ok: true, result }));
        } catch (e) {
          ws.send(JSON.stringify({ rid: m.rid, ok: false, error: e instanceof Error ? e.message : String(e) }));
        }
      });
      return;
    }

    // The Cartoon Studio tab. Newest tab wins; the previous one is told to go.
    client?.close(4000, "Another Cartoon Studio tab connected");
    client = ws;
    log("Cartoon Studio connected");
    ws.on("message", (data) => {
      let msg: { id?: number; ok?: boolean; result?: unknown; error?: string };
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (typeof msg.id !== "number") return;
      const w = waiting.get(msg.id);
      if (!w) return;
      clearTimeout(w.timer);
      waiting.delete(msg.id);
      if (msg.ok) w.resolve(msg.result);
      else w.reject(new Error(msg.error ?? "The app reported an error."));
    });
    ws.on("close", () => {
      if (client === ws) client = null;
      log("Cartoon Studio disconnected");
      for (const [id, w] of waiting) {
        clearTimeout(w.timer);
        w.reject(new Error("Cartoon Studio disconnected while working."));
        waiting.delete(id);
      }
    });
  });
}

function becomeRelay() {
  mode = "relay";
  log(`port ${PORT} is taken by another bridge; relaying through it`);
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  upstream = ws;
  ws.on("message", (data) => {
    let m: { rid?: number; ok?: boolean; result?: unknown; error?: string };
    try {
      m = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (typeof m.rid !== "number") return;
    const w = relayWaiting.get(m.rid);
    if (!w) return;
    clearTimeout(w.timer);
    relayWaiting.delete(m.rid);
    if (m.ok) w.resolve(m.result);
    else w.reject(new Error(m.error ?? "The bridge reported an error."));
  });
  const lost = () => {
    if (upstream !== ws) return;
    upstream = null;
    for (const [id, w] of relayWaiting) {
      clearTimeout(w.timer);
      w.reject(new Error("The main bridge stopped. Try again."));
      relayWaiting.delete(id);
    }
    // The owner went away: try to take over the port (or relay to whoever did).
    setTimeout(start, 500 + Math.random() * 700);
  };
  ws.on("close", lost);
  ws.on("error", () => {
    /* 'close' follows */
  });
}

function start() {
  mode = "starting";
  const wss = new WebSocketServer({
    host: "127.0.0.1",
    port: PORT,
    maxPayload: 256 * 1024 * 1024, // a relay forwards whole imported files (up to 100 MB) through here
    verifyClient: (info, done) => {
      // Browser pages must come from an allowed address. No Origin = another local process (relay).
      const ok = info.origin ? ORIGINS.has(info.origin) : true;
      if (!ok) log(`refused connection from origin ${info.origin}`);
      done(ok, 403, "Origin not allowed");
    },
  });
  wss.on("listening", () => becomeOwner(wss));
  wss.on("error", (e: NodeJS.ErrnoException) => {
    if (owner === wss) return;
    wss.close();
    if (e.code === "EADDRINUSE") becomeRelay();
    else {
      mode = "failed";
      failReason = `Bridge could not start: ${e.message}`;
      log(failReason);
    }
  });
}
start();

/* ----------------------------- MCP tools ----------------------------- */

const mcp = new McpServer({ name: "cartoon-studio", version: "0.1.0" });

const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], ...(isError ? { isError: true } : {}) });
const fail = (e: unknown) => text(e instanceof Error ? e.message : String(e), true);

mcp.registerTool(
  "get_command_reference",
  {
    title: "Command reference",
    description: "Read this first. Explains every command run_commands accepts, with units and rules.",
    annotations: { readOnlyHint: true },
  },
  async () => text(COMMAND_REFERENCE),
);

mcp.registerTool(
  "get_studio_state",
  {
    title: "Project state",
    description:
      "What is in the open Cartoon Studio project right now: scenes, objects with positions, imported models (with their clips and morph targets), camera. Call before writing commands.",
    annotations: { readOnlyHint: true },
  },
  async () => {
    try {
      return text(JSON.stringify(await ask("state"), null, 1));
    } catch (e) {
      return fail(e);
    }
  },
);

mcp.registerTool(
  "run_commands",
  {
    title: "Run editor commands",
    description:
      "Apply a batch of editor commands to the active scene of the open project (see get_command_reference). All-or-nothing, one undo step for the user. Deleting things (objects, scenes, keyframes, clips, audio clips) asks the user for permission in the app. Typical flow: get_studio_state, run_commands, take_screenshot to check, adjust.",
    inputSchema: {
      commands: z.array(z.record(z.string(), z.unknown())).min(1).max(MAX_COMMANDS).describe("List of command objects, each with a 'type'."),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  },
  async ({ commands }) => {
    try {
      const report = (await ask("run", { commands }, 130_000)) as { ok: boolean; error?: string; results?: { ok: boolean; message: string }[] };
      return text(JSON.stringify(report, null, 1), !report.ok);
    } catch (e) {
      return fail(e);
    }
  },
);

mcp.registerTool(
  "take_screenshot",
  {
    title: "Screenshot of the 3D viewport",
    description: "A picture of what the editor viewport shows now (editor camera, not necessarily the scene camera). Use it to check your work.",
    annotations: { readOnlyHint: true },
  },
  async () => {
    try {
      const shot = (await ask("screenshot")) as { base64: string; width: number; height: number };
      return {
        content: [
          { type: "image" as const, data: shot.base64, mimeType: "image/jpeg" },
          { type: "text" as const, text: `${shot.width}x${shot.height} viewport picture` },
        ],
      };
    } catch (e) {
      return fail(e);
    }
  },
);

/* ----- files, projects, library, export ----- */

const IMPORTABLE = /\.(glb|gltf|vrm|wav|mp3|ogg|oga|webm|m4a|aac|flac|png|jpe?g|webp)$/i;
const MAX_IMPORT_BYTES = 100 * 1024 * 1024;

mcp.registerTool(
  "import_files",
  {
    title: "Import files into the project",
    description:
      "Bring files from this PC into the open project, like the Import buttons: 3D models (.glb, .gltf with embedded data, .vrm), audio (.wav .mp3 .ogg .m4a .flac .webm) and images (.png .jpg .webp). Give full paths, e.g. C:\\Users\\me\\Videos\\models\\Appu.glb. Only files with those extensions, up to 100 MB each. Returns what each model contains (clips, morph targets, bones, materials) so you can use it in commands. After importing a model use add_model, after audio use place_audio, after an image use set_background or set_texture.",
    inputSchema: { paths: z.array(z.string().min(1).max(1000)).min(1).max(40).describe("Full file paths.") },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  async ({ paths }) => {
    const out: Record<string, unknown>[] = [];
    for (const p of paths) {
      try {
        const abs = path.resolve(p);
        if (!IMPORTABLE.test(abs)) throw new Error("Only .glb .gltf .vrm (models), .wav .mp3 .ogg .m4a .flac .webm (audio) and .png .jpg .webp (images) can be imported.");
        const st = await fs.promises.stat(abs);
        if (!st.isFile()) throw new Error("Not a file.");
        if (st.size === 0) throw new Error("The file is empty.");
        if (st.size > MAX_IMPORT_BYTES) throw new Error(`Too large (${Math.round(st.size / 1048576)} MB, the limit is 100 MB).`);
        const buf = await fs.promises.readFile(abs);
        const r = (await ask("import", { name: path.basename(abs), base64: buf.toString("base64") }, 240_000)) as Record<string, unknown>;
        out.push({ file: abs, ...r });
      } catch (e) {
        out.push({ file: p, error: e instanceof Error ? e.message : String(e) });
      }
    }
    return text(JSON.stringify(out, null, 1), out.length > 0 && out.every((x) => "error" in x));
  },
);

mcp.registerTool(
  "project_action",
  {
    title: "Projects: list, open, create, save",
    description:
      "list = projects in the user's workspace folder. open = open one by name (the current project is saved first). create = new project with name and optional aspect (16:9 or 9:16), resolution (720p or 1080p), fps (24, 30 or 60). save = save the open project now (it also saves by itself a few seconds after changes). Needs the workspace folder to be chosen in the app.",
    inputSchema: {
      action: z.enum(["list", "open", "create", "save"]),
      name: z.string().min(1).max(120).optional(),
      aspect: z.enum(["16:9", "9:16"]).optional(),
      resolution: z.enum(["720p", "1080p"]).optional(),
      fps: z.union([z.literal(24), z.literal(30), z.literal(60)]).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  async (args) => {
    try {
      return text(JSON.stringify(await ask("project", args, 60_000), null, 1));
    } catch (e) {
      return fail(e);
    }
  },
);

mcp.registerTool(
  "library_action",
  {
    title: "Library of characters and scenes",
    description:
      "The shared library in the workspace folder, usable from every project. list = names of saved characters and scenes. save_character (object, name) and save_scene (name, optional scene) save from the open project. add_character (name) places a saved character in the active scene; add_scene (name) adds a saved scene to the project.",
    inputSchema: {
      action: z.enum(["list", "save_character", "save_scene", "add_character", "add_scene"]),
      name: z.string().min(1).max(120).optional(),
      object: z.string().min(1).max(120).optional(),
      scene: z.string().min(1).max(120).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  async (args) => {
    try {
      return text(JSON.stringify(await ask("library", args, 120_000), null, 1));
    } catch (e) {
      return fail(e);
    }
  },
);

mcp.registerTool(
  "export_video",
  {
    title: "Render the video (MP4)",
    description:
      "Renders the project to an MP4 in the user's browser (their GPU) and saves it in the project's Exports folder. action start: quality draft (720p 24fps, for checking), final (1080p 30fps), or leave out to use the project's own format; scenes optionally lists scene names to render only those. It returns at once: then call action status every 10-20 seconds until done or error. action cancel stops it. Rendering needs the Cartoon Studio tab to stay in front and the PC awake. Tell the user the file path when done.",
    inputSchema: {
      action: z.enum(["start", "status", "cancel"]),
      quality: z.enum(["draft", "final"]).optional(),
      scenes: z.array(z.string().min(1).max(120)).max(50).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  async (args) => {
    try {
      return text(JSON.stringify(await ask("export", args, 60_000), null, 1));
    } catch (e) {
      return fail(e);
    }
  },
);

async function main() {
  await mcp.connect(new StdioServerTransport());
}
main().catch((e) => {
  log("fatal", e);
  process.exit(1);
});
