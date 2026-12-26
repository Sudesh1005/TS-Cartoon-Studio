import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { report } from "../report.mjs";
const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).split("\\").join("/").replace(/[\/]+$/, "");
const require = createRequire(ROOT + "/package.json");
const puppeteer = require("puppeteer-core");
const dir = ROOT + "/tests/e2e/.work";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const setRange = (l, v) => page.evaluate((l, v) => {
  const el = [...document.querySelectorAll("label")].find((x) => x.textContent.trim().startsWith(l))?.querySelector("input");
  if (!el) throw new Error("no slider " + l);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(v));
  el.dispatchEvent(new Event("input", { bubbles: true }));
}, l, v);
const pickSelect = (optionText, value) => page.evaluate((o, v) => {
  const sel = [...document.querySelectorAll("select")].find((s) => [...s.options].some((x) => x.textContent === o));
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(sel, v ?? [...sel.options].find((x) => x.textContent === o).value);
  sel.dispatchEvent(new Event("change", { bubbles: true }));
}, optionText, value);
const S = (fn, ...a) => page.evaluate(new Function("...a", `const S=window.__cartoon.three.scene; ${fn}`), ...a);
const opfs = (src) => page.evaluate(async (src) => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("ws5", { create: true }); return await new Function("root", `return (async()=>{${src}})()`)(root); }, src);
const projJson = (name) => opfs(`const d=await (await root.getDirectoryHandle('Projects')).getDirectoryHandle(${JSON.stringify(name)}); return JSON.parse(await (await (await d.getFileHandle('project.json')).getFile()).text());`);
const objCount = async () => (await text()).match(/(\d+) obj/)?.[1];
const checks = {};

await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { await r.removeEntry("ws5", { recursive: true }); } catch {} await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws5", { create: true })); });
await sleep(400);
await page.click('button[type="submit"]'); await page.waitForSelector("header"); await sleep(800);
await (await page.$('input[type="file"]')).uploadFile(ROOT + "/samples/RobotExpressive.glb");
await sleep(2500);

// ---- 1. preset layout is ONE undo step
await btn("Scene", '[role="tab"]'); await sleep(200);
const before = Number(await objCount());
await pickSelect("Village"); 
await btn("Build layout"); await sleep(800);
const after = Number(await objCount());
checks.villageBuilt = after - before;
checks.groundAndSky = await S(`let g=false; S.traverse(o=>{ if(o.isMesh && o.geometry.type==='CircleGeometry') g=true; }); return {ground:g, bgIsTexture: !!S.background?.isTexture};`);
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
checks.undoRemovedWholeLayout = Number(await objCount()) === before;
await page.keyboard.down("Control"); await page.keyboard.press("y"); await page.keyboard.up("Control"); await sleep(300);
checks.redoRestoredLayout = Number(await objCount()) === after;
await page.screenshot({ path: dir + "/p4-village.png" });

// ---- 2. forest look: fog + color; lighting
await pickSelect("Village", "forest");
await btn("Apply look"); await sleep(400);
checks.forestFog = await S(`return S.fog ? [S.fog.near, S.fog.far] : null;`);
await setRange("Ambient", 0.3); await sleep(200);
checks.ambient = await S(`let v=null; S.traverse(o=>{ if(o.isHemisphereLight) v=o.intensity; }); return v;`);
await page.evaluate(() => [...document.querySelectorAll("label")].find((l) => l.textContent.trim().startsWith("Shadows")).querySelector("input").click()); await sleep(300);
checks.shadowsOff = (await S(`let v=null; S.traverse(o=>{ if(o.isDirectionalLight) v=o.castShadow; }); return v;`)) === false;
await setRange("Sun height", 20); await sleep(200);
checks.sunY = await S(`let y=null; S.traverse(o=>{ if(o.isDirectionalLight) y=+o.position.y.toFixed(1); }); return y;`); // 30*sin(20deg)=10.3

// ---- 3. add a prop, change its color
await btn("House");
await sleep(300);
checks.propSelected = (await text()).includes("▲ house");
checks.propHasChildren = await S(`let n=0; S.traverse(o=>{ if(o.userData.objectId && o.children.length>=5) n++; }); return n>=1;`);

// ---- 4. scene camera save / go
await btn("Save current view"); await sleep(300);
const camSaved = await page.evaluate(() => window.__cartoon.three.camera.position.toArray().map((x) => +x.toFixed(2)));
await page.evaluate(() => { const c = window.__cartoon.three.camera; c.position.set(30, 30, 30); window.__cartoon.three.invalidate(); });
await btn("Go to scene camera"); await sleep(300);
const camBack = await page.evaluate(() => window.__cartoon.three.camera.position.toArray().map((x) => +x.toFixed(2)));
checks.cameraRestored = JSON.stringify(camSaved) === JSON.stringify(camBack);

// ---- 5. background picture
await pickSelect("Sky gradient", "image"); await sleep(200);
const fi = (await page.$$('input[type="file"]')).at(-1);
await fi.uploadFile(dir + "/red.png"); await sleep(1200);
checks.backgroundImage = await S(`return S.background && S.background.isTexture ? [S.background.image.width, S.background.mapping] : null;`); // flat backdrop => mapping 300
await pickSelect("Sky gradient", "sky"); await sleep(200);

// ---- 6. duplicate + delete scene
const objsScene1 = Number(await objCount());
await btn("Duplicate scene"); await sleep(500);
t: {
  const t = await text();
  checks.duplicated = t.includes("scene 1 copy") && (t.match(/\d+ obj/g) ?? []).length === 2;
}
checks.dupObjCount = (await text()).match(/(\d+) obj/g);
await btn("Delete scene"); await sleep(400);
checks.deletedDuplicate = !(await text()).includes("scene 1 copy");
await btn("Delete scene"); await sleep(400);
checks.cannotDeleteLast = (await text()).includes("at least one scene");

// ---- 7. save scene to library (has a model + props)
await sleep(3200);
await btn("Save to Scene Library"); await sleep(1500);
checks.sceneLibraryFiles = await opfs(`const d=await (await (await root.getDirectoryHandle('Library')).getDirectoryHandle('Scenes')).getDirectoryHandle('Scene 1'); const n=[]; for await (const [x,h] of d.entries()) { if(h.kind==='directory'){ for await (const [y] of h.entries()) n.push(x+'/'+y);} else n.push(x);} return n.sort();`);

// ---- 8. reuse in a second project
await btn("▶ TS Cartoon Studio"); await page.waitForSelector("form"); await sleep(600);
await page.evaluate(() => { const i = document.querySelector("form input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, "Story Two"); i.dispatchEvent(new Event("input", { bubbles: true })); });
await btn("Create project"); await page.waitForSelector("header"); await sleep(1000);
checks.sceneInLibraryList = (await text()).includes("scene library") && (await text()).includes("scene 1");
await page.evaluate(() => [...document.querySelectorAll("li")].filter((l) => l.textContent.includes("Scene 1") && l.querySelector("button")?.textContent === "Add").at(-1).querySelector("button").click());
await sleep(3500);
t2: {
  const t = await text();
  checks.sceneAddedFromLibrary = t.includes("◆ robotexpressive") && t.includes("▲ house");
}
checks.fogCarriedOver = await S(`return S.fog ? S.fog.near : null;`);
await sleep(3200);
const p2 = await projJson("Story Two");
checks.project2 = { scenes: p2.scenes.length, assets: p2.assets.map((a) => a.path), fog: p2.scenes[1]?.environment.fog.enabled, shadows: p2.scenes[1]?.lighting.shadows, cam: !!p2.scenes[1]?.camera, objs: p2.scenes[1]?.objects.length };
await page.screenshot({ path: dir + "/p4-scene2.png" });

// ---- 9. persistence of project 1 (env, props, camera)
await btn("▶ TS Cartoon Studio"); await page.waitForSelector("form"); await sleep(600);
await page.reload({ waitUntil: "networkidle0" }); await sleep(800);
await page.evaluate(() => [...document.querySelectorAll("ul button")].find((b) => b.textContent.includes("My First Story")).click());
await page.waitForSelector("header"); await sleep(2500);
checks.reopen = await S(`let sh=null; S.traverse(o=>{ if(o.isDirectionalLight) sh=o.castShadow; }); return {fog: S.fog? S.fog.near:null, shadows: sh, bg: !!S.background};`);
checks.reopenObjects = (await text()).includes("▲ house") && (await text()).includes("◆ robotexpressive");

const code = report(checks, errors);
await browser.close();
process.exit(code);
