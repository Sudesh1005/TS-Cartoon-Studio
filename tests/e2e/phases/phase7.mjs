import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { report } from "../report.mjs";
const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).split("\\").join("/").replace(/[\/]+$/, "");
const require = createRequire(ROOT + "/package.json");
const puppeteer = require("puppeteer-core");
const dir = ROOT + "/tests/e2e/.work";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"), headless: true, args: ["--no-sandbox", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"], defaultViewport: { width: 2400, height: 950 } });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
const text = async () => (await page.evaluate(() => document.body.innerText)).toLowerCase();
const btn = async (label, scope = "button") => {
  const h = await page.evaluateHandle((t, s) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim().toLowerCase().startsWith(t.toLowerCase())), label, scope);
  const el = h.asElement(); if (!el) throw new Error("no button: " + label); await el.click();
};
const scene = (fn, ...a) => page.evaluate(new Function("...a", `const S=window.__cartoon.three.scene; ${fn}`), ...a);
const seekTo = async (t) => {
  const r = await page.evaluate(() => { const el = document.querySelector("section[aria-label=Timeline] .sticky.top-0"); const b = el.getBoundingClientRect(); return { l: b.left, y: b.top + 10 }; });
  await page.mouse.click(r.l + t * 80, r.y); await sleep(300);
};
const pick = (label, v) => page.evaluate((l, v) => { const el = document.querySelector(`select[aria-label="${l}"]`); if (!el) throw new Error("no select " + l); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("change", { bubbles: true })); }, label, v);
const selectObject = (name) => page.evaluate((n) => { const el = [...document.querySelectorAll("button, li, div")].filter((e) => e.children.length <= 3 && e.textContent.trim().toLowerCase().endsWith(n.toLowerCase()) && e.textContent.length < 60).find((e) => e.closest("aside, div")); (el.querySelector("button") ?? el).click(); }, name);
const chips = () => page.$$eval('[aria-label^="Keyframe Lip sync"]', (e) => e.map((x) => ({ label: x.getAttribute("aria-label"), letter: x.textContent })));
const checks = {};
const infl = (name) => scene(`let v=null; S.traverse(o=>{ if(o.isMesh && o.morphTargetDictionary && '${name}' in o.morphTargetDictionary) v=o.morphTargetInfluences[o.morphTargetDictionary['${name}']]; }); return v;`);

await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { await r.removeEntry("ws8", { recursive: true }); } catch {} await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws8", { create: true })); });
await sleep(400);
await page.click('button[type="submit"]');
await page.waitForSelector("header"); await sleep(800);
const up = await page.$('input[type="file"]');
await up.uploadFile(ROOT + "/samples/RobotExpressive.glb"); await sleep(2500);
await (await page.$('input[type="file"]')).uploadFile(dir + "/morphquad.glb"); await sleep(1500);
await btn("Lip Sync"); await sleep(500);

// ---- morph quad: auto-detect
await selectObject("morphquad"); await sleep(400);
checks.panelShown = (await text()).includes("mouth rig");
await btn("Auto-detect"); await sleep(400);
checks.modeMorph = await page.$eval('select[aria-label="Lip-sync method"]', (e) => e.value) === "morph";
checks.mapA = await page.$eval('select[aria-label="Morph for A"]', (e) => e.value) === "viseme_aa";
checks.mapMBP = await page.$eval('select[aria-label="Morph for MBP"]', (e) => e.value) === "viseme_PP";

// ---- tap shapes: A at 1 s, rest at 2 s via hotkey, O at 3 s via hotkey
await seekTo(1);
await btn("1"); // palette button text starts with hotkey digit then label
await sleep(400);
checks.keyChipA = (await chips()).some((c) => c.letter === "A");
await seekTo(2); await page.keyboard.press("0"); await sleep(300);
await seekTo(3); await page.keyboard.press("4"); await sleep(300);
const cs = await chips();
checks.threeKeys = cs.length === 3 && cs.map((c) => c.letter).join("") === "A–O";
await seekTo(1); checks.aAt1 = Math.abs((await infl("viseme_aa")) - 1) < 0.02;
await seekTo(1.5); checks.aHeld = Math.abs((await infl("viseme_aa")) - 1) < 0.02;
await seekTo(2); checks.restAt2 = Math.abs(await infl("viseme_aa")) < 0.02;
await seekTo(3); checks.oAt3 = Math.abs((await infl("viseme_O")) - 1) < 0.02 && Math.abs(await infl("viseme_aa")) < 0.02;
await seekTo(0); checks.closedAt0 = Math.abs(await infl("viseme_aa")) < 0.02 && Math.abs(await infl("viseme_O")) < 0.02;

// undo the O key
await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(400);
checks.undoKey = (await chips()).length === 2;
await page.keyboard.down("Control"); await page.keyboard.press("y"); await page.keyboard.up("Control"); await sleep(400);

// ---- edit a key: select 1s chip, change to E, amount
const chipPos = async (idx) => page.evaluate((i) => { const c = [...document.querySelectorAll('[aria-label^="Keyframe Lip sync"]')][i]; const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, idx);
let p = await chipPos(0); await page.mouse.click(p.x, p.y); await sleep(400);
await pick("Key viseme", "2"); await sleep(400);
checks.keyChangedToE = (await chips())[0].letter === "E";
await seekTo(1); checks.eAt1 = Math.abs((await infl("viseme_E")) - 1) < 0.02;
// shift all keys later by 0.1
p = await chipPos(0); await page.mouse.click(p.x, p.y); await sleep(300);
await btn("later"); await sleep(400);
checks.shifted = (await chips())[0].label.includes("1.10");
await btn("← earlier"); await sleep(300);

// ---- preview-only mode doesn't create keys
await page.evaluate(() => [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Click adds a keyframe")).querySelector("input").click());
await seekTo(0.5);
await page.click('button[aria-label="Mouth U"]'); await sleep(400);
checks.previewShows = Math.abs((await infl("viseme_U")) - 1) < 0.02;
checks.previewNoKey = (await chips()).length === 3;
await page.click('button[aria-label="Mouth U"]'); await sleep(400);
checks.previewCleared = Math.abs(await infl("viseme_U")) < 0.02;
await page.evaluate(() => [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Click adds a keyframe")).querySelector("input").click());

// ---- auto from voice: import speech.wav as a voice clip at 0
await btn("Voice"); await sleep(400);
await (await page.$('input[aria-label="Import audio files"]')).uploadFile(dir + "/speech.wav"); await sleep(1500);
await seekTo(0);
await page.evaluate(() => { const li = [...document.querySelectorAll("li")].find((l) => l.textContent.includes("speech")); [...li.querySelectorAll("button")].find((b) => b.textContent === "Voice").click(); });
await sleep(500);
await page.keyboard.press("Escape");
await btn("Lip Sync"); await sleep(500);
await selectObject("morphquad"); await sleep(300);
await btn("Generate from"); await sleep(800);
const gen = await chips();
checks.generatedKeys = gen.length >= 6 && gen.length < 40;
checks.generatedCount = gen.length;
// loud burst at 0.5-1.0: some shape active; silence 1.1-1.4: all closed
await seekTo(0.8);
const loud = (await Promise.all(["viseme_aa", "viseme_E", "viseme_I", "viseme_O", "viseme_U"].map(infl))).reduce((a, b) => a + b, 0);
checks.mouthOpenOnLoud = loud > 0.3;
await seekTo(1.25);
const quiet = (await Promise.all(["viseme_aa", "viseme_E", "viseme_I", "viseme_O", "viseme_U"].map(infl))).reduce((a, b) => a + b, 0);
checks.mouthClosedOnSilence = quiet < 0.05;

// ---- real playback keeps the mouth moving with the audio
await seekTo(0);
await page.keyboard.press("Space"); await sleep(1000);
const seen = new Set();
for (let i = 0; i < 16; i++) { seen.add(((await infl("viseme_aa")) + (await infl("viseme_O"))).toFixed(1)); await sleep(60); }
await page.keyboard.press("Space"); await sleep(200);
checks.mouthMovesDuringPlayback = seen.size > 1;

// ---- jaw rig on the robot
await selectObject("robotexpressive"); await sleep(400);
await pick("Lip-sync method", "jaw"); await sleep(300);
checks.jawDefaultsToHeadBone = await page.$eval('select[aria-label="Jaw bone"]', (e) => e.value) === "Head"; await sleep(300);
await seekTo(3.5);
await btn("1"); await sleep(400);   // A key at 3.5 s
const headX = () => scene(`let r=null; S.traverse(o=>{ if(o.isBone && o.name==='Head') r=o.rotation.x; }); return r;`);
await seekTo(0.2); const h0 = await headX();
await seekTo(3.5); const h1 = await headX();
checks.jawOpens = Math.abs((h1 - h0) - 0.35) < 0.03;

// ---- drawn mouth on the robot
await pick("Lip-sync method", "sprite"); await sleep(500);
const mouthInfo = () => scene(`let m=null; S.traverse(o=>{ if(o.name==='__mouth') m={v:o.userData.viseme, parent:o.parent.name}; }); return m;`);
await seekTo(3.5); const m1 = await mouthInfo();
await seekTo(0.2); const m0 = await mouthInfo();
checks.spriteExists = !!m1 && m1.parent === "Head";
checks.spriteShowsA = m1?.v === 1;
checks.spriteRestAtStart = m0?.v === 0;
checks.spriteInfo = [m0, m1];
await page.evaluate(() => { const el = document.querySelector('input[aria-label="Mouth size"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "0.5"); el.dispatchEvent(new Event("input", { bubbles: true })); });
await sleep(400);
checks.spriteResized = (await scene(`let s=null; S.traverse(o=>{ if(o.name==='__mouth') s=o.scale.x; }); return s;`)) === 0.5;
await pick("Lip-sync method", "none"); await sleep(400);
checks.spriteRemoved = (await mouthInfo()) === null;
await pick("Lip-sync method", "sprite"); await sleep(400);

// ---- persistence
await sleep(3500);
await page.reload({ waitUntil: "networkidle0" }); await sleep(800);
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws8")); });
await sleep(800);
await page.evaluate(() => [...document.querySelectorAll("ul button")].find((b) => b.textContent.includes("My First Story")).click());
await page.waitForSelector("header"); await sleep(3000);
await btn("Lip Sync"); await sleep(400);
await selectObject("robotexpressive"); await sleep(400);
checks.rigPersisted = await page.$eval('select[aria-label="Lip-sync method"]', (e) => e.value) === "sprite";
checks.spriteAfterReload = !!(await mouthInfo());
await selectObject("morphquad"); await sleep(400);
checks.keysPersisted = (await chips()).length >= 6;
checks.morphMapPersisted = await page.$eval('select[aria-label="Morph for A"]', (e) => e.value) === "viseme_aa";

await page.screenshot({ path: dir + "/p7-lipsync.png" });
const code = report(checks, errors);
await browser.close();
process.exit(code);
