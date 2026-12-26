import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { report } from "../report.mjs";
const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).split("\\").join("/").replace(/[\/]+$/, "");
const require = createRequire(ROOT + "/package.json");
const puppeteer = require("puppeteer-core");
const dir = ROOT + "/tests/e2e/.work";
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js");
const WS = require("ws");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = {}; const errors = [];

const transport = new StdioClientTransport({ command: "node", args: [ROOT + "/apps/mcp/dist/server.cjs"], env: { ...process.env, CARTOON_MCP_PORT: "7799" }, stderr: "pipe" });
const mcp = new Client({ name: "test", version: "1" });
await mcp.connect(transport);
const tools = (await mcp.listTools()).tools.map((t) => t.name).sort();
checks.tools = tools.join(",");
checks.toolsOk = tools.join(",") === "export_video,get_command_reference,get_studio_state,import_files,library_action,project_action,run_commands,take_screenshot";
const ref = await mcp.callTool({ name: "get_command_reference", arguments: {} });
checks.referenceHasCommands = ref.content[0].text.includes("add_model") && ref.content[0].text.includes("set_mouth");
const notConn = await mcp.callTool({ name: "get_studio_state", arguments: {} });
checks.notConnectedMessage = notConn.isError === true && notConn.content[0].text.includes("not connected");

// origin checks on the bridge
const tryWs = (origin) => new Promise((res) => { const w = new WS("ws://127.0.0.1:7799", origin ? { origin } : {}); w.on("open", () => { w.close(); res("open"); }); w.on("error", () => res("refused")); w.on("unexpected-response", () => res("refused")); });
checks.evilOriginRefused = (await tryWs("http://evil.example")) === "refused";
// a local process without an Origin may only relay: it cannot pose as the browser
const fake = new WS("ws://127.0.0.1:7799"); await new Promise((r) => fake.on("open", r)); fake.send(JSON.stringify({ hello: "cartoon-studio" }));
await sleep(300);
const stillNot = await mcp.callTool({ name: "get_studio_state", arguments: {} });
checks.noOriginCannotImpersonateBrowser = stillNot.isError === true && stillNot.content[0].text.includes("not connected");
fake.close();

const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"), headless: true, args: ["--no-sandbox", "--ignore-gpu-blocklist"], defaultViewport: { width: 2400, height: 950 } });
await browser.defaultBrowserContext().overridePermissions("http://localhost:5173", ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
const page = await browser.newPage();
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
const text = async () => (await page.evaluate(() => document.body.innerText)).toLowerCase();
const btn = async (label) => { const h = await page.evaluateHandle((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().toLowerCase().startsWith(t.toLowerCase())), label); const el = h.asElement(); if (!el) throw new Error("no button: " + label); await el.click(); };
const P = () => page.evaluate(() => { const s = window.__cartoon.stores.project.getState(); const sc = s.project.scenes.find((x) => x.id === s.activeSceneId); return { scenes: s.project.scenes.map((x) => x.name), active: sc.name, dur: sc.duration, objs: sc.objects.map((o) => ({ n: o.name, k: o.kind, p: o.position, r: o.rotation, s: o.scale, prop: o.prop })), tracks: sc.tracks.map((t) => t.object + ":" + t.channel + ":" + t.keys.length), clips: sc.clips.map((c) => c.clip + "@" + c.start + "/" + c.length), cam: sc.camera, bg: sc.environment.background.skyTop, past: s.past.length }; });
const run = async (commands) => { const r = await mcp.callTool({ name: "run_commands", arguments: { commands } }); return { isError: !!r.isError, body: JSON.parse(r.content[0].text.startsWith("{") ? r.content[0].text : JSON.stringify({ raw: r.content[0].text })) }; };

await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { await r.removeEntry("ws10", { recursive: true }); } catch {} await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws10", { create: true })); });
await sleep(400);
await page.click('button[type="submit"]');
await page.waitForSelector("header"); await sleep(800);
await (await page.$('input[type="file"]')).uploadFile(ROOT + "/samples/RobotExpressive.glb"); await sleep(2500);
await btn("AI"); await sleep(400);
checks.panelShown = (await text()).includes("claude desktop") && (await text()).includes("copy-paste");

// connect the bridge (test port, so a bridge that Claude Desktop is running right now is left alone)
await page.evaluate(() => window.__cartoon.stores.ai.getState().set({ port: 7799 }));
await page.evaluate(() => { const cb = [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Let Claude Desktop connect")).querySelector("input"); cb.click(); });
for (let i = 0; i < 20; i++) { if ((await page.evaluate(() => window.__cartoon.stores.ai.getState().status)) === "connected") break; await sleep(300); }
checks.connected = (await page.evaluate(() => window.__cartoon.stores.ai.getState().status)) === "connected";
checks.statusText = (await text()).includes("connected");

// state
const st = JSON.parse((await mcp.callTool({ name: "get_studio_state", arguments: {} })).content[0].text);
checks.stateHasModel = st.projectOpen && st.models.some((m) => m.name.includes("RobotExpressive") && m.clips.some((c) => c.name === "Walking") && m.morphs.includes("Angry"));
const before = await P();

// build a scene with one batch
const batch = [
  { type: "apply_preset", preset: "village" },
  { type: "set_scene", duration: 6 },
  { type: "add_model", asset: "RobotExpressive", name: "Hero", height: 1.8, position: [0, 0, 0], rotation_y_deg: 90 },
  { type: "add_primitive", kind: "box", name: "Crate", position: [2, 0.5, 1], color: "#aa5522" },
  { type: "update_object", object: "Crate", scale: [1, 2, 1] },
  { type: "set_keyframe", object: "Hero", channel: "position", time: 0, value: [-3, 0, 0] },
  { type: "set_keyframe", object: "Hero", channel: "position", time: 4, value: [3, 0, 0], ease: "linear" },
  { type: "add_animation_clip", object: "Hero", clip: "Walking", start: 0, length: 4 },
  { type: "set_expression", object: "Hero", morph: "Angry", time: 2, value: 1 },
  { type: "set_camera", position: [0, 3, 9], target: [0, 1, 0], fov: 40 },
  { type: "set_environment", sky_top: "#112244" },
  { type: "set_lighting", sun_intensity: 2.2 },
];
const r1 = await run(batch);
checks.batchOk = !r1.isError && r1.body.ok === true && r1.body.results.length === batch.length;
const after = await P();
checks.heroAdded = after.objs.some((o) => o.n === "Hero");
checks.heroHeightScale = (() => { const h = after.objs.find((o) => o.n === "Hero"); return h && h.s[0] > 0 && h.s[0] < 5; })();
checks.heroYawRad = (() => { const h = after.objs.find((o) => o.n === "Hero"); return h && Math.abs(h.r[1] - Math.PI / 2) < 1e-6; })();
checks.crateScaled = after.objs.find((o) => o.n === "Crate")?.s[1] === 2;
checks.presetObjects = after.objs.length > 8;
checks.duration6 = after.dur === 6;
checks.tracks = after.tracks.some((t) => t.endsWith(":position:2")) && after.tracks.some((t) => t.includes("morph:Angry"));
checks.clip = after.clips.length === 1 && after.clips[0].startsWith("Walking@0/4");
checks.camera = after.cam && after.cam.fov === 40 && after.cam.position[2] === 9;
checks.sky = after.bg === "#112244";
checks.oneUndoStep = after.past === before.past + 1;

// atomic failure: second command is wrong, first must be rolled back
const cnt = (await P()).objs.length;
const r2 = await run([{ type: "add_primitive", kind: "sphere", name: "Ball" }, { type: "add_animation_clip", object: "Hero", clip: "Moonwalk", start: 0 }]);
checks.badClipRejected = r2.isError && JSON.stringify(r2.body).includes("Moonwalk");
checks.atomic = (await P()).objs.length === cnt && !(await P()).objs.some((o) => o.n === "Ball");
const r3 = await run([{ type: "add_primitive", kind: "hexagon" }]);
checks.schemaRejected = r3.isError && JSON.stringify(r3.body).includes("Nothing was changed");
const r4 = await run([{ type: "update_object", object: "Nobody", position: [0, 0, 0] }]);
checks.unknownObjectHelpful = r4.isError && JSON.stringify(r4.body).includes("Objects:");
const r5 = await run([{ type: "set_keyframe", object: "Hero", channel: "position", time: 99, value: [0, 0, 0] }]);
checks.timeBeyondSceneRejected = r5.isError && JSON.stringify(r5.body).includes("after the end");

// undo reverts the whole batch in one go
await page.evaluate(() => window.__cartoon.stores.project.getState().undo());
const un = await P();
checks.undoWholeBatch = !un.objs.some((o) => o.n === "Hero") && un.objs.length === before.objs.length && un.clips.length === 0;
await page.evaluate(() => window.__cartoon.stores.project.getState().redo());
checks.redoBatch = (await P()).objs.some((o) => o.n === "Hero");

// delete asks for permission: deny then allow
const pDeny = run([{ type: "remove_object", object: "Crate" }]);
await page.waitForFunction(() => document.querySelector('[role=dialog]'), { timeout: 8000 });
checks.dialogShown = (await text()).includes("wants to delete") && (await text()).includes("crate");
await btn("Deny");
const d1 = await pDeny;
checks.denied = d1.isError && JSON.stringify(d1.body).includes("denied") && (await P()).objs.some((o) => o.n === "Crate");
const pAllow = run([{ type: "remove_object", object: "Crate" }]);
await page.waitForFunction(() => document.querySelector('[role=dialog]'), { timeout: 8000 });
await btn("Allow");
const d2 = await pAllow;
checks.allowedDelete = !d2.isError && !(await P()).objs.some((o) => o.n === "Crate");

// screenshot
const shot = await mcp.callTool({ name: "take_screenshot", arguments: {} });
const img = shot.content.find((c) => c.type === "image");
checks.screenshot = !!img && img.mimeType === "image/jpeg" && img.data.length > 3000;
if (img) (await import("node:fs")).writeFileSync(dir + "/p10-shot.jpg", Buffer.from(img.data, "base64"));

// new scene via command + select
const r6 = await run([{ type: "add_scene", name: "Night", duration: 5 }, { type: "add_prop", kind: "lamp", name: "Lamp", position: [1, 0, 1] }]);
const ns = await P();
checks.sceneAdded = !r6.isError && ns.active === "Night" && ns.dur === 5 && ns.objs.some((o) => o.n === "Lamp");
await page.evaluate(() => window.__cartoon.stores.project.getState().undo());
checks.undoAfterAddScene = !(await P()).objs.some((o) => o.n === "Lamp");

// ---- copy-paste mode
await page.evaluate(() => navigator.clipboard.writeText(""));
await page.type('textarea[placeholder^="e.g."]', "A quiet street with a bench");
await btn("Copy prompt"); await sleep(400);
const clip = await page.evaluate(() => navigator.clipboard.readText());
checks.promptCopied = clip.includes("add_prop") && clip.includes("A quiet street with a bench") && clip.includes("RobotExpressive") && clip.includes('"commands"');
const reply = "Sure! Here you go:\n```json\n{\"commands\":[{\"type\":\"add_prop\",\"kind\":\"bench\",\"name\":\"Bench A\",\"position\":[0,0,2]},{\"type\":\"add_prop\",\"kind\":\"lamp\",\"name\":\"Lamp A\",\"position\":[2,0,2]}]}\n```\nI skipped the dog, no model.";
await page.evaluate((t) => { const ta = document.querySelector('textarea[placeholder^="{"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, t); ta.dispatchEvent(new Event("input", { bubbles: true })); }, reply);
await sleep(300);
checks.previewShown = (await text()).includes("2 command(s) ready") && (await text()).includes("add bench");
await btn("Run commands"); await sleep(400);
checks.pasteApplied = (await P()).objs.some((o) => o.n === "Bench A") && (await P()).objs.some((o) => o.n === "Lamp A");
// invalid replies
await page.evaluate((t) => { const ta = document.querySelector('textarea[placeholder^="{"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, t); ta.dispatchEvent(new Event("input", { bubbles: true })); }, "no json here");
await sleep(200);
checks.noJsonMessage = (await text()).includes("could not find a json command list");
await page.evaluate((t) => { const ta = document.querySelector('textarea[placeholder^="{"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, t); ta.dispatchEvent(new Event("input", { bubbles: true })); }, '[{"type":"add_prop","kind":"dragon"}]');
await sleep(200);
checks.invalidShown = (await text()).includes("#1 (add_prop)");
checks.runDisabledOnInvalid = await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Run commands").disabled);

// ---- several bridge processes at once (Claude Desktop starts more than one)
const server = ROOT + "/apps/mcp/dist/server.cjs";
const mcp2 = new Client({ name: "test2", version: "1" });
await mcp2.connect(new StdioClientTransport({ command: "node", args: [server], env: { ...process.env, CARTOON_MCP_PORT: "7799" }, stderr: "pipe" }));
const st2 = JSON.parse((await mcp2.callTool({ name: "get_studio_state", arguments: {} })).content[0].text);
checks.relayState = st2.projectOpen === true;
const rr = await mcp2.callTool({ name: "run_commands", arguments: { commands: [{ type: "add_primitive", kind: "sphere", name: "RelayBall" }] } });
checks.relayRun = !rr.isError && (await P()).objs.some((o) => o.n === "RelayBall");
const sh2 = await mcp2.callTool({ name: "take_screenshot", arguments: {} });
checks.relayScreenshot = !!sh2.content.find((c) => c.type === "image");
const rd = mcp2.callTool({ name: "run_commands", arguments: { commands: [{ type: "remove_object", object: "RelayBall" }] } });
await page.waitForFunction(() => document.querySelector("[role=dialog]"), { timeout: 8000 });
await btn("Allow");
const rdr = await rd;
checks.relayDeleteAsksUser = !rdr.isError && !(await P()).objs.some((o) => o.n === "RelayBall");
// the first process (owner) exits: the second one takes over and the app reconnects by itself
await mcp.close();
let takeover = false;
for (let i = 0; i < 30 && !takeover; i++) { await sleep(1000); try { const r = await mcp2.callTool({ name: "get_studio_state", arguments: {} }); takeover = !r.isError; } catch {} }
checks.takeoverAfterOwnerExit = takeover;

// disconnect
await page.evaluate(() => { const cb = [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Let Claude Desktop connect")).querySelector("input"); cb.click(); });
await sleep(600);
const off = await mcp2.callTool({ name: "get_studio_state", arguments: {} });
checks.disconnectedAfterSwitchOff = off.isError === true;

const code = report(checks, errors);
await browser.close(); await mcp2.close();
process.exit(code);
