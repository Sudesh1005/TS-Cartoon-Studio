import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { report } from "../report.mjs";
const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).split("\\").join("/").replace(/[\/]+$/, "");
import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
const require = createRequire(ROOT + "/package.json");
const puppeteer = require("puppeteer-core");
const ffmpeg = require("ffmpeg-static");
const dir = ROOT + "/tests/e2e/.work";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"), headless: true, args: ["--no-sandbox", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"], defaultViewport: { width: 2400, height: 950 } });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
const text = async () => (await page.evaluate(() => document.body.innerText)).toLowerCase();
const btn = async (label) => {
  const h = await page.evaluateHandle((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().toLowerCase().startsWith(t.toLowerCase())), label);
  const el = h.asElement(); if (!el) throw new Error("no button: " + label); await el.click();
};
const job = () => page.evaluate(() => { const s = window.__cartoon.stores.job.getState(); return { running: s.running, error: s.error, result: s.result && { name: s.result.name, bytes: s.result.bytes, audio: s.result.audioCodec, path: s.result.path, took: s.result.tookSeconds }, p: s.progress && s.progress.frame }; });
const waitDone = async (ms = 150000) => { const t0 = Date.now(); for (;;) { await sleep(500); const j = await job(); if (!j.running && (j.result || j.error)) return j; if (Date.now() - t0 > ms) throw new Error("export timeout " + JSON.stringify(j)); } };
const files = (name) => page.evaluate(async (name) => { const root = await navigator.storage.getDirectory(); const w = await root.getDirectoryHandle("ws9"); const p = (await (await w.getDirectoryHandle("Projects")).entries().next()).value[1]; const out = []; for await (const [n, h] of (await p.getDirectoryHandle(name)).entries()) out.push({ name: n, size: (await h.getFile()).size }); return out; }, name);
const pull = async (name, to) => { const b64 = await page.evaluate(async (name) => { const root = await navigator.storage.getDirectory(); const w = await root.getDirectoryHandle("ws9"); const p = (await (await w.getDirectoryHandle("Projects")).entries().next()).value[1]; const f = await (await (await p.getDirectoryHandle("Exports")).getFileHandle(name)).getFile(); const u = new Uint8Array(await f.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }, name); fs.writeFileSync(to, Buffer.from(b64, "base64")); };
const info = (file) => spawnSync(ffmpeg, ["-hide_banner", "-i", file], { encoding: "utf8" }).stderr;
const px = (file, t, crop = "") => { const o = spawnSync(ffmpeg, ["-v", "error", "-ss", String(t), "-i", file, "-frames:v", "1", "-vf", `${crop}scale=8:8,format=gray`, "-f", "rawvideo", "-"], { encoding: "buffer" }).stdout; return [...o]; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const diff = (a, b) => mean(a.map((x, i) => Math.abs(x - b[i])));
const checks = {};

await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { await r.removeEntry("ws9", { recursive: true }); } catch {} await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws9", { create: true })); });
await sleep(400);
await page.click('button[type="submit"]');
await page.waitForSelector("header"); await sleep(800);
await (await page.$('input[type="file"]')).uploadFile(ROOT + "/samples/RobotExpressive.glb"); await sleep(2500);
await btn("Voice"); await sleep(300);
await (await page.$('input[aria-label="Import audio files"]')).uploadFile(dir + "/tone.wav"); await sleep(1500);

// ---- build two scenes through the store (same actions the UI uses)
await page.evaluate(() => {
  const st = window.__cartoon.stores.project;
  let s = st.getState();
  const sc = s.project.scenes[0]; const o = sc.objects[0];
  s.setKey(o.id, "position", 0, [-2, 0, 0], {});
  s.setKey(o.id, "position", 2, [2, 0, 0], {});
  s.addClip({ id: crypto.randomUUID(), object: o.id, clip: "Walking", start: 0, length: 2, loop: true, speed: 1 });
  s.updateScene(sc.id, { duration: 2, transition: { type: "fade", duration: 1 } });
  s.updateScene(sc.id, { camera: { position: [0, 3, 9], target: [0, 1.5, 0], fov: 50 } });
  const asset = s.project.assets.find((a) => a.kind === "audio");
  const tid = crypto.randomUUID();
  s.addAudioTrack({ id: tid, name: "Voice 1", kind: "voice", volume: 1, mute: false, solo: false });
  s.addAudioClips([{ id: crypto.randomUUID(), track: tid, asset: asset.id, start: 0, offset: 0, length: 3, volume: 1, fadeIn: 0, fadeOut: 0 }]);
  s.duplicateScene(sc.id);
  s = st.getState();
  const b = s.project.scenes[1];
  s.updateScene(b.id, { duration: 1, name: "Second", transition: { type: "cut", duration: 1 } });
  s.updateSettings({ resolution: "720p", fps: 24 });
  s.selectScene(s.project.scenes[0].id);
});
await btn("Export"); await sleep(500);
checks.panel = (await text()).includes("render mp4 in this browser");
checks.sceneList = (await text()).includes("scene 1") && (await text()).includes("second");

// ---- reorder up/down and back
await page.click('button[aria-label="Move Scene 1 later"]'); await sleep(300);
const order1 = await page.evaluate(() => window.__cartoon.stores.project.getState().project.scenes.map((s) => s.name).join(","));
await page.click('button[aria-label="Move Scene 1 earlier"]'); await sleep(300);
const order2 = await page.evaluate(() => window.__cartoon.stores.project.getState().project.scenes.map((s) => s.name).join(","));
checks.reorder = order1 === "Second,Scene 1" && order2 === "Scene 1,Second";

// ---- full export
const t0 = Date.now();
await btn("Export MP4");
await sleep(2500);
checks.progressShown = (await text()).includes("frame") || (await job()).running;
let j = await waitDone();
checks.exportOk = !!j.result && !j.error;
checks.exportError = j.error;
checks.audioAac = j.result?.audio;
checks.tookSeconds = Math.round((Date.now() - t0) / 1000);
const ex = await files("Exports");
const mp4 = ex.find((f) => f.name.endsWith(".mp4"));
checks.fileSaved = !!mp4 && mp4.size > 30000;
checks.fileSize = mp4?.size;
await sleep(500);
checks.videoElement = await page.$eval('video[aria-label="Exported video"]', (v) => new Promise((res) => { if (v.readyState >= 1) res(v.duration); else v.onloadedmetadata = () => res(v.duration); setTimeout(() => res(-1), 5000); }));
if (mp4) {
  await pull(mp4.name, dir + "/out_full.mp4");
  const i = info(dir + "/out_full.mp4");
  checks.ffmpegInfo = i.split("\n").filter((l) => /Duration|Stream/.test(l)).map((l) => l.trim());
  checks.is720p24 = /h264/.test(i) && /1280x720/.test(i) && /24 fps/.test(i);
  checks.hasAac = /Audio: aac/.test(i);
  const early = px(dir + "/out_full.mp4", 0.6), mid = px(dir + "/out_full.mp4", 1.5);
  checks.picture = mean(early) > 40;                      // not black
  checks.motion = diff(early, mid) > 3;                   // robot walked
  const dark = px(dir + "/out_full.mp4", 1.96);           // end of scene 1, fading out
  const darkB = px(dir + "/out_full.mp4", 2.0);           // first frames of scene 2, still black
  const normalB = px(dir + "/out_full.mp4", 2.6);
  checks.fadeOut = mean(dark) < mean(early) * 0.5;
  checks.fadeInStartsBlack = mean(darkB) < mean(normalB) * 0.5;
  const vol = spawnSync(ffmpeg, ["-hide_banner", "-i", dir + "/out_full.mp4", "-af", "volumedetect", "-vn", "-f", "null", "-"], { encoding: "utf8" }).stderr;
  const mv = vol.match(/mean_volume: (-?[\d.]+) dB/);
  checks.audioAudible = !!mv && parseFloat(mv[1]) > -40;
  checks.meanVolume = mv?.[1];
}

// ---- scene-only export in 9:16
await page.evaluate(() => { const s = window.__cartoon.stores.project.getState(); s.updateSettings({ aspect: "9:16" }); s.selectScene(s.project.scenes[1].id); });
await sleep(300);
await page.evaluate(() => [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Only")).querySelector("input").click());
await btn("Export MP4");
j = await waitDone();
checks.sceneOnlyOk = !!j.result && !j.error;
const ex2 = (await files("Exports")).filter((f) => f.name.endsWith(".mp4"));
checks.twoFiles = ex2.length === 2;
const second = ex2.find((f) => f.name.includes("Second"));
if (second) {
  await pull(second.name, dir + "/out_scene.mp4");
  const i2 = info(dir + "/out_scene.mp4");
  checks.shorts = /720x1280/.test(i2);
  checks.sceneDur = (i2.match(/Duration: 00:00:0(\d\.\d+)/) || [])[1];
}

// ---- cancel
await page.evaluate(() => { const s = window.__cartoon.stores.project.getState(); s.updateSettings({ aspect: "16:9", resolution: "1080p", fps: 60 }); });
await page.evaluate(() => [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Whole video")).querySelector("input").click());
await btn("Export MP4"); await sleep(2500);
await btn("Cancel"); await sleep(1500);
const jc = await job();
checks.cancelStopped = !jc.running && !jc.result;
checks.noExtraFileAfterCancel = (await files("Exports")).filter((f) => f.name.endsWith(".mp4")).length === 2;
checks.stageUnmounted = await page.evaluate(() => !document.querySelector("canvas[style*='-100000']") && ![...document.querySelectorAll("div")].some((d) => d.style.left === "-100000px"));

// ---- editor still fine
await btn("Scene"); await sleep(500);
checks.editorViewport = await page.evaluate(() => !!window.__cartoon.three.scene);

await page.screenshot({ path: dir + "/p8-export.png" });
const code = report(checks, errors);
await browser.close();
process.exit(code);
