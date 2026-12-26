import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { report } from "../report.mjs";
const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).split("\\").join("/").replace(/[\/]+$/, "");
const require = createRequire(ROOT + "/package.json");
const puppeteer = require("puppeteer-core");
const dir = ROOT + "/tests/e2e/.work";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"), headless: true, args: ["--no-sandbox", "--ignore-gpu-blocklist"], defaultViewport: { width: 2400, height: 950 } });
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
const checks = {};
const headX = () => scene(`let x=null; S.traverse(o=>{ if(o.isBone && o.name==='Head'){ const v=new o.position.constructor(); o.getWorldPosition(v); x=v.x; } }); return x;`);
const seekTo = async (t) => {
  const r = await page.evaluate(() => { const el = document.querySelector("section[aria-label=Timeline] .sticky.top-0"); const b = el.getBoundingClientRect(); return { l: b.left, y: b.top + 10 }; });
  await page.mouse.click(r.l + t * 80, r.y); await sleep(250);
};
const setNum = async (label, v) => {
  await page.click(`input[aria-label="${label}"]`, { clickCount: 3 });
  await page.keyboard.down("Control"); await page.keyboard.press("a"); await page.keyboard.up("Control");
  await page.keyboard.type(String(v)); await sleep(300);
};
const pick = (label, v) => page.evaluate((l, v) => { const el = document.querySelector(`select[aria-label="${l}"]`); if (!el) throw new Error("no select " + l); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("change", { bubbles: true })); }, label, v);
const rows = async () => (await text()).includes("position");

await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { await r.removeEntry("ws5", { recursive: true }); } catch {} await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws5", { create: true })); });
await sleep(400);
await page.click('button[type="submit"]');
await page.waitForSelector("header"); await sleep(800);
await (await page.$('input[type="file"]')).uploadFile(ROOT + "/samples/RobotExpressive.glb");
await sleep(2500);
await btn("Animation"); await sleep(400);

// ---- keyframe position: key at 0 (Key button), move at 2s
const x0 = await headX();
await seekTo(0);
await btn("Key"); await sleep(300);
checks.trackRows = (await text()).includes("position") && (await text()).includes("rotation") && (await text()).includes("scale");
const px = await page.$eval('input[aria-label="Position x"]', (e) => Number(e.value));
await seekTo(2);
await setNum("Position x", px + 5);
const x2 = await headX();
checks.movedAt2 = Math.abs(x2 - x0 - 5) < 0.01;
await seekTo(1);
const x1 = await headX();
checks.halfAt1 = Math.abs(x1 - x0 - 2.5) < 0.05;   // ease is symmetric: midpoint = 0.5
await seekTo(3);
checks.holdsAfter = Math.abs((await headX()) - x0 - 5) < 0.01;
await seekTo(0);
checks.backAt0 = Math.abs((await headX()) - x0) < 0.01;
// static base value untouched while animated?
checks.inspectorShowsAnimated = (await page.$eval('input[aria-label="Position x"]', (e) => Number(e.value))) === px;

// ---- playback
await seekTo(0);
await page.keyboard.press("Space"); await sleep(1100);
await page.keyboard.press("Space"); await sleep(200);
const xp = await headX();
checks.playMoved = xp > x0 + 0.3 && xp < x0 + 5; checks.dbgPlay = [x0, xp];

// ---- undo / redo of keyframe edits
await seekTo(2);
await setNum("Position x", px + 9);
checks.edited = Math.abs((await headX()) - x0 - 9) < 0.01;
await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
checks.undoKey = Math.abs((await headX()) - x0 - 5) < 0.01;
await page.keyboard.down("Control"); await page.keyboard.press("y"); await page.keyboard.up("Control"); await sleep(300);
checks.redoKey = Math.abs((await headX()) - x0 - 9) < 0.01;
await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);

// ---- hold ease on key at 2s: select the diamond, set ease hold -> at 1s should still be x0
const dm = await page.evaluate(() => { const d = document.querySelector('[aria-label^="Keyframe Position at 0.00"]'); const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
await page.mouse.click(dm.x, dm.y);
await page.waitForSelector('select[aria-label="Key ease"]', { timeout: 8000 }).catch(() => {}); await sleep(300);
await pick("Key ease", "hold"); await sleep(300);
await seekTo(1);
checks.holdEase = Math.abs((await headX()) - x0) < 0.01;
await page.mouse.click(dm.x, dm.y); await page.waitForSelector('select[aria-label="Key ease"]', { timeout: 8000 }); await pick("Key ease", "linear"); await sleep(300);
checks.linearEase = Math.abs((await headX()) - x0 - 2.5) < 0.05;

// ---- clip
await seekTo(0);
const sel = await page.$('select[aria-label="Add animation clip"]');
checks.clipSelect = !!sel;
await pick("Add animation clip", "Walking"); await sleep(400);
const armRot = () => scene(`let r=null; S.traverse(o=>{ if(o.isBone && o.name==='UpperLegL') r=o.quaternion.x+o.quaternion.y+o.quaternion.z; }); return r;`);
await seekTo(0.1); const a1 = await armRot();
await seekTo(0.45); const a2 = await armRot();
checks.clipAnimatesBones = a1 !== null && a2 !== null && Math.abs(a1 - a2) > 0.01;
checks.clipBlock = (await page.$$eval("section[aria-label=Timeline] [title^=Walking]", (e) => e.length)) === 1;

// ---- face morph keys
await btn("Character"); await sleep(400);
await btn("Faces"); await sleep(200);
await seekTo(0);
await page.evaluate(() => { const l = [...document.querySelectorAll("aside label")].find((x) => x.textContent.trim().startsWith("Angry")); l.parentElement.querySelector("button").click(); });
await sleep(300);
await seekTo(2);
await page.evaluate(() => { const l = [...document.querySelectorAll("aside label")].find((x) => x.textContent.includes("Angry")); const el = l.querySelector("input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "1"); el.dispatchEvent(new Event("input", { bubbles: true })); });
await sleep(300);
const angry = () => scene(`let v=null; S.traverse(o=>{ if(o.isMesh && o.morphTargetDictionary && 'Angry' in o.morphTargetDictionary) v=o.morphTargetInfluences[o.morphTargetDictionary.Angry]; }); return v;`);
checks.morphAt2 = Math.abs((await angry()) - 1) < 0.01;
await seekTo(1);
checks.morphMid = Math.abs((await angry()) - 0.5) < 0.05;
checks.faceRow = (await text()).includes("face · angry");

// ---- camera key
await btn("Animation"); await sleep(300);
await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Scene").pop().click()); await sleep(400);
await seekTo(0);
await btn("◆ Key camera"); await sleep(300);
checks.cameraTracks = (await text()).includes("camera position") && (await text()).includes("camera fov");

// ---- duplicate scene keeps animation, remapped to new object ids
await btn("Duplicate scene"); await sleep(600);
await sleep(3500);
checks.dupScene = await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); const w = await r.getDirectoryHandle("ws5"); const p = await (await w.getDirectoryHandle("Projects")).entries().next(); const f = await (await p.value[1].getFileHandle("project.json")).getFile(); const j = JSON.parse(await f.text()); const [a, b] = j.scenes; const ids = new Set(b.objects.map((o) => o.id)); return { scenes: j.scenes.length, sameTracks: a.tracks.length === b.tracks.length, remapped: b.tracks.filter((t) => t.object !== "camera").every((t) => ids.has(t.object)) && b.tracks.every((t) => t.object === "camera" || !a.objects.some((o) => o.id === t.object)), clips: b.clips.length }; });

// ---- reload persistence
await sleep(3500);
await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Scene 1") && !b.textContent.includes("copy"))?.click()); await sleep(600);
const tracksBefore = (await page.$$("section[aria-label=Timeline] [aria-label^=Keyframe]")).length;
await page.reload({ waitUntil: "networkidle0" }); await sleep(800);
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws5")); });
await sleep(800);
const pj = await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); const w = await r.getDirectoryHandle("ws5"); const p = await (await w.getDirectoryHandle("Projects")).entries().next(); const d = p.value[1]; const f = await (await d.getFileHandle("project.json")).getFile(); const j = JSON.parse(await f.text()); return { tracks: j.scenes[0].tracks.length, clips: j.scenes[0].clips.length, chans: j.scenes[0].tracks.map(t=>t.channel) }; });
checks.savedJson = pj;
await page.evaluate(() => [...document.querySelectorAll("ul button")].find((b) => b.textContent.includes("My First Story")).click());
await page.waitForSelector("header"); await sleep(2500);
await btn("Animation").catch(() => {}); await sleep(500);
const tracksAfter = (await page.$$("section[aria-label=Timeline] [aria-label^=Keyframe]")).length;
checks.persisted = tracksBefore > 0 && tracksAfter === tracksBefore;
checks.tracksCount = [tracksBefore, tracksAfter];

await page.screenshot({ path: dir + "/p5-timeline.png" });
const code = report(checks, errors);
await browser.close();
process.exit(code);
