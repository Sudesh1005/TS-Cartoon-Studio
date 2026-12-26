import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { report } from "../report.mjs";
const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).split("\\").join("/").replace(/[\/]+$/, "");
import fs from "node:fs";
import zlib from "node:zlib";
const require = createRequire(ROOT + "/package.json");
const puppeteer = require("puppeteer-core");
const dir = ROOT + "/tests/e2e/.work";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 8x8 solid red PNG
function png() {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(8, 0); ihdr.writeUInt32BE(8, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.concat(Array.from({ length: 8 }, () => Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: 8 }, () => [255, 0, 0]).flat())])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
fs.writeFileSync(dir + "/red.png", png());
fs.writeFileSync(dir + "/fake.png", "not an image");

const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"), headless: true, args: ["--no-sandbox", "--ignore-gpu-blocklist"], defaultViewport: { width: 2400, height: 900 } });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
const text = async () => (await page.evaluate(() => document.body.innerText)).toLowerCase();
const btn = async (label, scope = "button") => {
  const h = await page.evaluateHandle((t, s) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim().toLowerCase().startsWith(t.toLowerCase())), label, scope);
  const el = h.asElement(); if (!el) throw new Error("no button: " + label); await el.click();
};
const setRange = (labelStart, v) => page.evaluate((l, v) => {
  const el = [...document.querySelectorAll("label")].find((x) => x.textContent.trim().startsWith(l))?.querySelector("input");
  if (!el) throw new Error("no slider " + l);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(v));
  el.dispatchEvent(new Event("input", { bubbles: true }));
}, labelStart, v);
const scene = (fn, ...a) => page.evaluate(new Function("...a", `const S=window.__cartoon.three.scene; ${fn}`), ...a);
const opfs = (src) => page.evaluate(async (src) => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("ws4", { create: true }); return await new Function("root", `return (async()=>{${src}})()`)(root); }, src);
const checks = {};

await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { await r.removeEntry("ws4", { recursive: true }); } catch {} await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws4", { create: true })); });
await sleep(400);
await page.click('button[type="submit"]');
await page.waitForSelector("header"); await sleep(800);
await (await page.$('input[type="file"]')).uploadFile(ROOT + "/samples/RobotExpressive.glb");
await sleep(2500);

// ---- Character workspace + Check tab
await btn("Character"); await sleep(400);
let t = await text();
checks.checkTab = t.includes("skeleton: 43 bones") && t.includes("3 expression morphs") && t.includes("no mouth controls");

// ---- Faces: morph slider changes the real mesh
await btn("Faces"); await sleep(200);
await setRange("Angry", 1); await sleep(300);
const angry = () => scene(`let v=null; S.traverse(o=>{ if(o.isMesh && o.morphTargetDictionary && 'Angry' in o.morphTargetDictionary) v=o.morphTargetInfluences[o.morphTargetDictionary.Angry]; }); return v;`);
checks.morphApplied = await angry();
await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
checks.morphUndone = await angry();
await page.keyboard.down("Control"); await page.keyboard.press("y"); await page.keyboard.up("Control"); await sleep(300);
checks.morphRedone = await angry();

// ---- Pose: bone rotation offset
const headRot = () => scene(`let r=null; S.traverse(o=>{ if(o.isBone && o.name==='Head') r=o.rotation.x; }); return r;`);
const before = await headRot();
await btn("Pose"); await sleep(200);
await page.type('input[placeholder^="Search"]', "Head"); await sleep(200);
await page.evaluate(() => [...document.querySelectorAll("ul button")].find((b) => b.textContent.trim().replace("● ", "") === "Head").click());
await sleep(200);
await setRange("X", 45); await sleep(300);
const after = await headRot();
checks.boneOffsetRad = +(after - before).toFixed(3); // expect ~0.785

// ---- Look: toon, hide part, color, texture
await btn("Look"); await sleep(200);
await page.evaluate(() => [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Cartoon shading for all")).querySelector("input").click());
await sleep(400);
checks.allToon = await scene(`let n=0,t=0; S.traverse(o=>{ if(o.isMesh && o.visible!==undefined){ const ms=[].concat(o.material); ms.forEach(m=>{n++; if(m.isMeshToonMaterial) t++;}); } }); return [t,n];`);
const firstMesh = await page.evaluate(() => document.querySelector('ul.max-h-36 label span').textContent);
await page.evaluate(() => document.querySelector("ul.max-h-36 input").click()); await sleep(300);
checks.meshHidden = (await scene(`let v=null; S.traverse(o=>{ if(o.isMesh && o.name===a[0]) v=o.visible; }); return v;`, firstMesh)) === false;

// bad image rejected, good image accepted
const texInput = (await page.$$('input[type="file"]')).at(-1);
await texInput.uploadFile(dir + "/fake.png"); await sleep(600);
checks.badImageRejected = (await text()).includes("could not be decoded");
await texInput.uploadFile(dir + "/red.png"); await sleep(800);
checks.textureListed = (await page.evaluate(() => [...document.querySelectorAll("select option")].map((o) => o.textContent))).includes("red.png");
// assign to first material
const texId = await page.evaluate(() => { const sel = document.querySelector("select"); const o = [...sel.options].find((x) => x.textContent === "red.png"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(sel, o.value); sel.dispatchEvent(new Event("change", { bubbles: true })); return o.value; });
await sleep(500);
checks.textureOnMesh = await scene(`let c=0; S.traverse(o=>{ if(o.isMesh) [].concat(o.material).forEach(m=>{ if(m.map && m.map.image && m.map.image.width===8) c++; }); }); return c;`);
// library copy unaffected: second instance later; save to library
await sleep(3200); // autosave
checks.textureFileOnDisk = await opfs(`const d=await (await (await root.getDirectoryHandle('Projects')).getDirectoryHandle('My First Story')).getDirectoryHandle('Textures'); const n=[]; for await (const [x] of d.entries()) n.push(x); return n;`);
await page.screenshot({ path: dir + "/p3-look.png" });

// ---- Save to library (use the tab, not the toolbar Save button)
await btn("Save", '[role="tab"]'); await sleep(200);
await page.evaluate(() => { const i = document.querySelector('aside[aria-label="Character"] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, "Robo Hero"); i.dispatchEvent(new Event("input", { bubbles: true })); });
await btn("Save to Character Library"); await sleep(1500);
checks.libraryOnDisk = await opfs(`const d=await (await (await root.getDirectoryHandle('Library')).getDirectoryHandle('Characters')).getDirectoryHandle('Robo Hero'); const n=[]; for await (const [x,h] of d.entries()) n.push(h.kind==='directory'?x+'/':x); return n.sort();`);
checks.libraryManifest = await opfs(`const d=await (await (await root.getDirectoryHandle('Library')).getDirectoryHandle('Characters')).getDirectoryHandle('Robo Hero'); const j=JSON.parse(await (await (await d.getFileHandle('character.json')).getFile()).text()); return {angry:j.character.morphs.Angry, bones:Object.keys(j.character.bones), textures:j.textures.length, hidden:j.character.hiddenMeshes.length};`);
checks.libraryListedLeft = (await text()).includes("robo hero");

// ---- Frame selected (F) moves the camera
const camBefore = await page.evaluate(() => window.__cartoon.three.camera.position.toArray().map((x) => +x.toFixed(2)));
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press("f"); await sleep(500);
const camAfter = await page.evaluate(() => window.__cartoon.three.camera.position.toArray().map((x) => +x.toFixed(2)));
checks.frameMovedCamera = JSON.stringify(camBefore) !== JSON.stringify(camAfter);
await page.screenshot({ path: dir + "/p3-character.png" });

// ---- Reuse in a second project
await btn("▶ TS Cartoon Studio");
await page.waitForSelector("form"); await sleep(600);
await page.evaluate(() => { const i = document.querySelector("form input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, "Story Two"); i.dispatchEvent(new Event("input", { bubbles: true })); });
await btn("Create project"); await page.waitForSelector("header"); await sleep(800);
await page.evaluate(() => [...document.querySelectorAll("li")].find((l) => l.textContent.includes("Robo Hero")).querySelector("button").click());
await sleep(3000);
t = await text();
checks.placedFromLibrary = t.includes("◆ robo hero");
await sleep(3200);
checks.project2Json = await opfs(`const d=await (await root.getDirectoryHandle('Projects')).getDirectoryHandle('Story Two'); const j=JSON.parse(await (await (await d.getFileHandle('project.json')).getFile()).text()); const o=j.scenes[0].objects[0]; return {assets:j.assets.map(a=>a.kind+':'+a.path), angry:o.character.morphs.Angry, hasBone:Object.keys(o.character.bones).length, toonAny:Object.values(o.character.materials).some(m=>m.toon), texMapped:Object.values(o.character.materials).some(m=>m.textureAssetId && j.assets.some(a=>a.id===m.textureAssetId))};`);
checks.angryInSecondProject = await angry();

// ---- Persistence: reload, reopen project 1 -> look restored
await page.reload({ waitUntil: "networkidle0" }); await sleep(800);
await page.evaluate(() => [...document.querySelectorAll("ul button")].find((b) => b.textContent.includes("My First Story")).click());
await page.waitForSelector("header"); await sleep(2500);
checks.reopenAngry = await angry();
checks.reopenToon = await scene(`let t=0; S.traverse(o=>{ if(o.isMesh) [].concat(o.material).forEach(m=>{ if(m.isMeshToonMaterial) t++; }); }); return t;`);
checks.reopenTexture = await scene(`let c=0; S.traverse(o=>{ if(o.isMesh) [].concat(o.material).forEach(m=>{ if(m.map && m.map.image && m.map.image.width===8) c++; }); }); return c;`);

const code = report(checks, errors);
await browser.close();
process.exit(code);
