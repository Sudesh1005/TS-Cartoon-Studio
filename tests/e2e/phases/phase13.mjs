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
const call = async (name, args) => { const r = await mcp.callTool({ name, arguments: args }); let body; try { body = JSON.parse(r.content[0].text); } catch { body = r.content[0].text; } return { isError: !!r.isError, body }; };

const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"), headless: true, args: ["--no-sandbox", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"], defaultViewport: { width: 2400, height: 950 } });
const page = await browser.newPage();
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
const btn = async (label) => { const h = await page.evaluateHandle((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().toLowerCase().startsWith(t.toLowerCase())), label); const el = h.asElement(); if (!el) throw new Error("no button: " + label); await el.click(); };
const S = () => page.evaluate(() => { const s = window.__cartoon.stores.project.getState(); const p = s.project; const sc = p.scenes.find((x) => x.id === s.activeSceneId); return { name: p.name, settings: p.settings, scenes: p.scenes.map((x) => ({ n: x.name, d: x.duration, tr: x.transition.type })), active: sc.name, objs: sc.objects.map((o) => ({ n: o.name, ch: o.character })), tracks: sc.tracks.map((t) => t.object + ":" + t.channel + ":" + t.keys.length), clips: sc.audioClips.length, atracks: sc.audioTracks.map((t) => t.name + ":" + t.kind + ":" + t.mute), bg: sc.environment.background, assets: p.assets.map((a) => a.kind) }; });

await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { await r.removeEntry("ws13", { recursive: true }); } catch {} await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws13", { create: true })); });
await sleep(400);
await page.click('button[type="submit"]');
await page.waitForSelector("header"); await sleep(800);
await btn("AI"); await sleep(400);
await page.evaluate(() => window.__cartoon.stores.ai.getState().set({ port: 7799 }));
await page.evaluate(() => { const cb = [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Let Claude Desktop connect")).querySelector("input"); cb.click(); });
for (let i = 0; i < 20; i++) { if ((await page.evaluate(() => window.__cartoon.stores.ai.getState().status)) === "connected") break; await sleep(300); }
checks.connected = (await page.evaluate(() => window.__cartoon.stores.ai.getState().status)) === "connected";

// a small picture to import (made in the page, saved to disk)
const png = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 64; c.height = 32; const g = c.getContext("2d"); g.fillStyle = "#3a7bd5"; g.fillRect(0, 0, 64, 32); return c.toDataURL("image/png").split(",")[1]; });
(await import("node:fs")).writeFileSync(dir + "/bg.png", Buffer.from(png, "base64"));

// ---- import_files: model, audio, image, and the failures
const imp = await call("import_files", { paths: [ROOT + "/samples/RobotExpressive.glb", dir + "/speech.wav", dir + "/bg.png", dir + "/notes.txt", dir + "/does-not-exist.glb", dir + "/not-a-model.glb"] });
const byName = (n) => imp.body.find((x) => x.file.replace(/\\/g, "/").endsWith(n));
checks.importModel = byName("RobotExpressive.glb")?.kind === "model" && byName("RobotExpressive.glb").clips.includes("Walking") && byName("RobotExpressive.glb").bones.length > 10 && byName("RobotExpressive.glb").morphs.includes("Angry");
checks.importAudio = byName("speech.wav")?.kind === "audio" && byName("speech.wav").seconds > 0.5;
checks.importImage = byName("bg.png")?.kind === "image";
checks.importTxtRejected = !!byName("notes.txt")?.error;
checks.importMissingRejected = !!byName("does-not-exist.glb")?.error;
checks.importBrokenModelRejected = !!byName("not-a-model.glb")?.error;
const st = JSON.parse((await mcp.callTool({ name: "get_studio_state", arguments: {} })).content[0].text);
checks.stateShowsAssets = st.audioFiles.some((a) => a.name === "speech.wav") && st.images.includes("bg.png") && st.models[0].bones.length > 10 && st.models[0].materials.length > 0;

// ---- a big batch with the new commands
const r1 = await call("run_commands", { commands: [
  { type: "add_model", asset: "RobotExpressive", name: "Hero", height: 1.8 },
  { type: "set_bone", object: "Hero", bone: st.models[0].bones.find((b) => /head/i.test(b)) ?? st.models[0].bones[0], rotation_deg: [0, 30, 0] },
  { type: "set_character", object: "Hero", toon: true },
  { type: "set_lipsync_rig", object: "Hero", mode: "auto" },
  { type: "place_audio", asset: "speech.wav", kind: "voice", start: 0.5, volume: 0.9, fade_in: 0.2 },
  { type: "generate_lipsync", object: "Hero" },
  { type: "set_background", kind: "image", texture: "bg.png" },
  { type: "set_transition", kind: "fade", duration: 1 },
  { type: "set_project", aspect: "9:16", resolution: "720p", fps: 24 },
  { type: "add_audio_track", kind: "music", name: "Score" },
  { type: "set_audio_track", track: "Score", volume: 0.3, mute: true },
  { type: "fit_scene_to_audio" },
] });
checks.bigBatchApplied = !r1.isError && r1.body.applied === true;
const a = await S();
const hero = a.objs.find((o) => o.n === "Hero");
checks.boneSet = Object.values(hero?.ch?.bones ?? {}).some((v) => Math.abs(v[1] - 0.5236) < 0.01);
checks.toonOn = Object.values(hero?.ch?.materials ?? {}).length > 0 && Object.values(hero.ch.materials).every((m) => m.toon);
checks.rigSet = !!hero?.ch?.lipsync && hero.ch.lipsync.mode !== "none";
checks.audioPlaced = a.clips === 1 && a.atracks.some((t) => t.startsWith("Voice")) && a.atracks.includes("Score:music:true");
checks.lipKeys = a.tracks.some((t) => t.includes(":viseme:") && Number(t.split(":").pop()) > 2);
checks.backgroundImage = a.bg.type === "image" && !!a.bg.imageAssetId;
checks.transitionFade = a.scenes[0].tr === "fade";
checks.projectFormat = a.settings.aspect === "9:16" && a.settings.fps === 24;
checks.sceneFitsAudio = a.scenes[0].d < 10;

// ---- a keyed bone, then remove keyframes asks the user and rolls back when denied
const r2 = await call("run_commands", { commands: [{ type: "set_bone", object: "Hero", bone: st.models[0].bones[1], rotation_deg: [10, 0, 0], time: 1 }, { type: "set_bone", object: "Hero", bone: st.models[0].bones[1], rotation_deg: [40, 0, 0], time: 2 }] });
checks.keyedBone = !r2.isError && (await S()).tracks.some((t) => t.includes(":bone:") && Number(t.split(":").pop()) >= 2);
const pDeny = call("run_commands", { commands: [{ type: "remove_keyframes", object: "Hero", channel: "bone:" + st.models[0].bones[1] }] });
await page.waitForFunction(() => document.querySelector("[role=dialog]"), { timeout: 8000 });
await btn("Deny");
const d1 = await pDeny;
checks.removeKeyframesDenied = d1.isError && (await S()).tracks.some((t) => t.includes("bone:"));
const pAllow = call("run_commands", { commands: [{ type: "remove_keyframes", object: "Hero", channel: "bone:" + st.models[0].bones[1] }] });
await page.waitForFunction(() => document.querySelector("[role=dialog]"), { timeout: 8000 });
await btn("Allow");
checks.removeKeyframesAllowed = !(await pAllow).isError && !(await S()).tracks.some((t) => t.includes("bone:"));

// ---- scenes: duplicate, move, remove (asks), failure rolls everything back
const r3 = await call("run_commands", { commands: [{ type: "duplicate_scene" }, { type: "add_scene", name: "Third" }, { type: "move_scene", scene: "Third", direction: "earlier" }] });
const b = await S();
checks.sceneOps = !r3.isError && b.scenes.length === 3 && b.scenes[1].n === "Third";
const r4 = await call("run_commands", { commands: [{ type: "set_project", fps: 60 }, { type: "place_audio", asset: "nope.wav", start: 0 }] });
checks.failedBatchRollsBackProject = r4.isError && (await S()).settings.fps === 24;
const pDel = call("run_commands", { commands: [{ type: "remove_scene", scene: "Third" }] });
await page.waitForFunction(() => document.querySelector("[role=dialog]"), { timeout: 8000 });
await btn("Allow");
checks.removeSceneAllowed = !(await pDel).isError && (await S()).scenes.length === 2;
const r5 = await call("run_commands", { commands: [{ type: "move_scene", scene: "Nope", direction: "later" }] });
checks.badSceneRefClearError = r5.isError && JSON.stringify(r5.body).includes("No scene");

// ---- library
await call("run_commands", { commands: [{ type: "select_scene", scene: "Scene 1" }] });
const l1 = await call("library_action", { action: "save_character", object: "Hero", name: "HeroLib" });
checks.librarySave = !l1.isError;
const l2 = await call("library_action", { action: "list" });
checks.libraryList = l2.body.characters.includes("HeroLib");
const l3 = await call("library_action", { action: "add_character", name: "HeroLib" });
checks.libraryAdd = !l3.isError && (await S()).objs.length >= 2;
const l4 = await call("library_action", { action: "add_character", name: "Nobody" });
checks.libraryUnknownClearError = l4.isError && JSON.stringify(l4.body).includes("Not in the library");

// ---- projects
const pr1 = await call("project_action", { action: "create", name: "Second Story", aspect: "9:16", resolution: "1080p", fps: 30 });
checks.projectCreate = !pr1.isError && (await S()).name === "Second Story" && (await S()).settings.resolution === "1080p";
const pr2 = await call("project_action", { action: "list" });
checks.projectList = pr2.body.projects.length >= 2;
const pr3 = await call("project_action", { action: "open", name: "My First Story" });
checks.projectOpen = !pr3.isError && (await S()).name === "My First Story" && (await S()).scenes.length === 2;
const pr4 = await call("project_action", { action: "save" });
checks.projectSave = !pr4.isError;
checks.projectOpenUnknown = (await call("project_action", { action: "open", name: "ghost" })).isError;

// ---- export: draft of one short scene, watched until done
await call("run_commands", { commands: [{ type: "select_scene", scene: "Scene 1" }, { type: "set_scene", duration: 1.5 }] });
const e1 = await call("export_video", { action: "start", quality: "draft", scenes: ["Scene 1"] });
checks.exportStarted = !e1.isError && e1.body.started === true && e1.body.frames > 0;
let e2; for (let i = 0; i < 90; i++) { e2 = await call("export_video", { action: "status" }); if (e2.body.done || e2.body.error) break; await sleep(1000); }
checks.exportDone = !!e2.body.done && e2.body.megabytes > 0 && String(e2.body.file).includes("Exports/");
const e3 = await call("export_video", { action: "start", scenes: ["Nope"] });
checks.exportBadSceneClearError = e3.isError && JSON.stringify(e3.body).includes("No scene");

const code = report(checks, errors);
await browser.close(); await mcp.close();
process.exit(code);
