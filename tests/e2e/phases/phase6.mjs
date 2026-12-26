import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { report } from "../report.mjs";
const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).split("\\").join("/").replace(/[\/]+$/, "");
const require = createRequire(ROOT + "/package.json");
const puppeteer = require("puppeteer-core");
const dir = ROOT + "/tests/e2e/.work";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: (process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"), headless: true,
  args: ["--no-sandbox", "--ignore-gpu-blocklist", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  defaultViewport: { width: 2400, height: 950 },
});
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
const text = async () => (await page.evaluate(() => document.body.innerText)).toLowerCase();
const btn = async (label, scope = "button") => {
  const h = await page.evaluateHandle((t, s) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim().toLowerCase().startsWith(t.toLowerCase())), label, scope);
  const el = h.asElement(); if (!el) throw new Error("no button: " + label); await el.click();
};
const checks = {};
const seekTo = async (t) => {
  const r = await page.evaluate(() => { const el = document.querySelector("section[aria-label=Timeline] .sticky.top-0"); const b = el.getBoundingClientRect(); return { l: b.left, y: b.top + 10 }; });
  await page.mouse.click(r.l + t * 80, r.y); await sleep(250);
};
const setRange = (label, v) => page.evaluate((l, v) => {
  const el = document.querySelector(`input[aria-label="${l}"]`);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(v));
  el.dispatchEvent(new Event("input", { bubbles: true }));
}, label, v);
const clips = () => page.$$eval("[data-clip]", (els) => els.map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.clip, l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; }));
const folder = (name) => page.evaluate(async (name) => {
  const root = await navigator.storage.getDirectory(); const w = await root.getDirectoryHandle("ws6");
  const p = (await (await w.getDirectoryHandle("Projects")).entries().next()).value[1];
  const d = await p.getDirectoryHandle(name); const out = [];
  for await (const [n, h] of d.entries()) out.push({ name: n, size: (await h.getFile()).size });
  return out;
}, name);
const readHead = (folderName, file, len) => page.evaluate(async (folderName, file, len) => {
  const root = await navigator.storage.getDirectory(); const w = await root.getDirectoryHandle("ws6");
  const p = (await (await w.getDirectoryHandle("Projects")).entries().next()).value[1];
  const f = await (await (await p.getDirectoryHandle(folderName)).getFileHandle(file)).getFile();
  return [...new Uint8Array(await f.slice(0, len).arrayBuffer())];
}, folderName, file, len);
// RMS of a WAV window (16-bit PCM, any channels) in the exported mix
const wavRms = (file, t0, t1) => page.evaluate(async (file, t0, t1) => {
  const root = await navigator.storage.getDirectory(); const w = await root.getDirectoryHandle("ws6");
  const p = (await (await w.getDirectoryHandle("Projects")).entries().next()).value[1];
  const f = await (await (await p.getDirectoryHandle("Exports")).getFileHandle(file)).getFile();
  const ab = await f.arrayBuffer(); const v = new DataView(ab);
  const ch = v.getUint16(22, true), sr = v.getUint32(24, true);
  let s = 0, n = 0;
  for (let i = Math.floor(t0 * sr); i < Math.floor(t1 * sr); i++) { const x = v.getInt16(44 + i * ch * 2, true) / 32768; s += x * x; n++; }
  return { rms: Math.sqrt(s / Math.max(1, n)), seconds: (ab.byteLength - 44) / (ch * 2 * sr), sr, ch };
}, file, t0, t1);

await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { await r.removeEntry("ws6", { recursive: true }); } catch {} await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws6", { create: true })); });
await sleep(400);
await page.click('button[type="submit"]');
await page.waitForSelector("header"); await sleep(800);
await btn("Voice"); await sleep(400);

// ---- mic list + record 2.2 s (no animation playback)
await page.evaluate(() => [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Play the animation")).querySelector("input").click());
await btn("Find mics"); await sleep(800);
checks.micsListed = await page.$$eval('select[aria-label="Microphone"] option', (o) => o.length);
await btn("● Record"); await sleep(1200);
checks.levelMoving = (await page.evaluate(async () => { let mx = 0; for (let i = 0; i < 30; i++) { mx = Math.max(mx, parseFloat(document.querySelector('[aria-label="Input level"] > div').style.width) || 0); await new Promise((r) => setTimeout(r, 60)); } return mx; })) > 0;
await btn("❚❚ Pause"); await sleep(600); // paused time must not be recorded
await btn("▶ Resume"); await sleep(1100);
await btn("■ Stop"); await sleep(1500);
let cl = await clips();
checks.recordedClip = cl.length === 1;
const t1 = await text();
checks.voiceTrack = t1.includes("voice 1");
const audioFiles = await folder("Audio");
checks.wavSaved = audioFiles.length === 1 && audioFiles[0].name.endsWith(".wav") && audioFiles[0].size > 100000;
checks.clipLen = cl[0] ? +(cl[0].w / 80).toFixed(2) : null; // seconds, should be ~2.3 (pause excluded)
const hasWave = await page.evaluate(() => { const c = document.querySelector("[data-clip] canvas"); const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; });
checks.waveformDrawn = hasWave > 50;

// ---- import audio: good + bad
await (await page.$('input[aria-label="Import audio files"]')).uploadFile(dir + "/tone.wav");
await sleep(1500);
checks.imported = (await folder("Audio")).some((f) => f.name.startsWith("tone"));
await (await page.$('input[aria-label="Import audio files"]')).uploadFile(dir + "/notaudio.wav");
await sleep(1000);
checks.badAudioRejected = (await text()).includes("notaudio.wav") && (await folder("Audio")).length === 2;
// add tone to Music at 4 s
await seekTo(4);
await page.evaluate(() => { const li = [...document.querySelectorAll("li")].find((l) => l.textContent.includes("tone")); [...li.querySelectorAll("button")].find((b) => b.textContent === "Music").click(); });
await sleep(500);
cl = await clips();
checks.musicTrack = (await text()).includes("music 1") && cl.length === 2;

// ---- split voice clip at 1.0 s with S
const voice = cl.sort((a, b) => a.t - b.t)[0];
await page.mouse.click(voice.l + 20, (voice.t + voice.b) / 2); await sleep(300);
await seekTo(1);
await page.keyboard.press("s"); await sleep(500);
cl = await clips();
checks.split = cl.length === 3;
await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(400);
checks.splitUndone = (await clips()).length === 2;
await page.keyboard.down("Control"); await page.keyboard.press("y"); await page.keyboard.up("Control"); await sleep(400);
checks.splitRedone = (await clips()).length === 3;

// ---- trim: drag right edge of the second voice piece 0.5s left
cl = (await clips()).sort((a, b) => a.l - b.l);
const piece = cl[1];
await page.mouse.move(piece.r - 3, (piece.t + piece.b) / 2);
await page.mouse.down(); await page.mouse.move(piece.r - 3 - 40, (piece.t + piece.b) / 2, { steps: 5 }); await page.mouse.up(); await sleep(400);
const after = (await clips()).sort((a, b) => a.l - b.l)[1];
checks.trimmed = Math.abs((piece.w - after.w) - 40) < 8;

// ---- fade + volume on selected clip
await setRange("Clip volume", 0.5); await sleep(200);
await page.click('input[aria-label="Fade in seconds"]', { clickCount: 3 });
await page.keyboard.down("Control"); await page.keyboard.press("a"); await page.keyboard.up("Control");
await page.keyboard.type("0.3"); await sleep(400);
checks.fadeShown = await page.$eval('input[aria-label="Fade in seconds"]', (e) => e.value === "0.3");

// ---- merge the two voice pieces
cl = (await clips()).sort((a, b) => a.l - b.l);
await page.mouse.click(cl[0].l + 15, (cl[0].t + cl[0].b) / 2); await sleep(200);
await page.keyboard.down("Shift");
await page.mouse.click(cl[1].l + 15, (cl[1].t + cl[1].b) / 2);
await page.keyboard.up("Shift"); await sleep(300);
await btn("Merge"); await sleep(2500);
checks.merged = (await clips()).length === 2 && (await folder("Audio")).length === 3;

// ---- playback: audio clock drives the playhead
await seekTo(0);
await page.keyboard.press("Space"); await sleep(1500);
const tc = await page.$eval("section[aria-label=Timeline] .font-mono", (e) => e.textContent);
await page.keyboard.press("Space"); await sleep(300);
const secs = (s) => { const m = s.match(/(\d+):(\d+):(\d+)/); return m ? +m[1] * 60 + +m[2] + +m[3] / 30 : 0; };
checks.audioClockAdvances = secs(tc) > 1.0 && secs(tc) < 2.2;
checks.timecode = tc;

// ---- mute music, export WAV mix: music window silent, voice window audible
await page.evaluate(() => [...document.querySelectorAll('[aria-label^="Mute Music"]')][0].click()); await sleep(300);
await btn("WAV"); await sleep(4000);
let ex = await folder("Exports");
checks.wavExport = ex.length === 1 && ex[0].name.endsWith(".wav");
const musicWin = await wavRms(ex[0].name, 4.2, 6.8);
const voiceWin = await wavRms(ex[0].name, 0.3, 1.6);
checks.mixSeconds = musicWin.seconds;
checks.mutedMusicSilent = musicWin.rms < 0.001;
checks.voiceAudible = voiceWin.rms > 0.01;
// unmute: music present (sine 0.5 -> rms ~0.35)
await page.evaluate(() => [...document.querySelectorAll('[aria-label^="Mute Music"]')][0].click()); await sleep(300);
await btn("WAV"); await sleep(4000);
ex = await folder("Exports");
const wavs = ex.filter((f) => f.name.endsWith(".wav")).sort((a, b) => a.name.localeCompare(b.name));
const musicOn = await wavRms(wavs.find((w) => w.name.endsWith("_2.wav")).name, 4.2, 6.8);
checks.musicAudible = musicOn.rms > 0.2 && musicOn.rms < 0.45; checks.musicRms = musicOn; checks.wavNames = wavs.map(w=>w.name);

// ---- MP3 export
await btn("MP3"); await sleep(5000);
ex = await folder("Exports");
const mp3 = ex.find((f) => f.name.endsWith(".mp3"));
checks.mp3 = !!mp3 && mp3.size > 20000;
if (mp3) { const h = await readHead("Exports", mp3.name, 3); checks.mp3Header = h[0] === 0xff || (h[0] === 0x49 && h[1] === 0x44); }

// ---- WebM export (real time)
await btn("WEBM"); await sleep(13000);
ex = await folder("Exports");
const wm = ex.find((f) => f.name.endsWith(".webm"));
checks.webm = !!wm && wm.size > 5000;
if (wm) { const h = await readHead("Exports", wm.name, 4); checks.webmHeader = h[0] === 0x1a && h[1] === 0x45 && h[2] === 0xdf && h[3] === 0xa3; }

// ---- record while the animation plays: clip starts where recording started, playhead moved
await seekTo(6);
await page.evaluate(() => { const c = [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Play the animation")).querySelector("input"); if (!c.checked) c.click(); });
const before = (await clips()).length;
await btn("● Record"); await sleep(1800);
const tcRec = await page.$eval("section[aria-label=Timeline] .font-mono", (e) => e.textContent);
await btn("■ Stop"); await sleep(1500);
const m = tcRec.match(/(\d+):(\d+):(\d+)/); const tsec = +m[1] * 60 + +m[2] + +m[3] / 30;
checks.playheadMovedWhileRecording = tsec > 7.2;
const cl2 = await clips();
checks.recordedAtPlayhead = cl2.length === before + 1;
const lastVoice = cl2.sort((a, b) => b.l - a.l)[0];
const tl = await page.evaluate(() => { const b = document.querySelector("section[aria-label=Timeline] .sticky.top-0").getBoundingClientRect(); return b.left; });
checks.clipStartsAt6 = Math.abs((lastVoice.l - tl) / 80 - 6) < 0.15 || cl2.some((c) => Math.abs((c.l - tl) / 80 - 6) < 0.15);

// ---- persistence: reload, reopen, waveform + clips back
await sleep(3500);
await page.reload({ waitUntil: "networkidle0" }); await sleep(800);
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws6")); });
await sleep(800);
await page.evaluate(() => [...document.querySelectorAll("ul button")].find((b) => b.textContent.includes("My First Story")).click());
await page.waitForSelector("header"); await sleep(2500);
await btn("Voice"); await sleep(500);
cl = await clips();
checks.persisted = cl.length === 3;
checks.waveAfterReload = await page.evaluate(() => { const c = document.querySelector("[data-clip] canvas"); const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n > 50; });

// ---- remove a used audio file is refused
await page.evaluate(() => document.querySelector('button[aria-label^="Remove Audio/tone"]').click()); await sleep(600);
checks.usedAssetProtected = (await text()).includes("cannot remove");

await page.screenshot({ path: dir + "/p6-voice.png" });
const code = report(checks, errors);
await browser.close();
process.exit(code);
