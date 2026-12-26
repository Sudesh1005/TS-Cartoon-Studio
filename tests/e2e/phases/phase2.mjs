import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { report } from "../report.mjs";
const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).split("\\").join("/").replace(/[\/]+$/, "");
const require = createRequire(ROOT + "/package.json");
const puppeteer = require("puppeteer-core");

const dir = ROOT + "/tests/e2e/.work";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: (process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"),
  headless: true,
  args: ["--no-sandbox", "--ignore-gpu-blocklist"],
  defaultViewport: { width: 2400, height: 860 },
});
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });

const text = () => page.evaluate(() => document.body.innerText);
const btn = async (label) => {
  const h = await page.evaluateHandle((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(t)), label);
  const el = h.asElement();
  if (!el) throw new Error("no button " + label);
  await el.click();
};
const posX = () => page.$eval('input[aria-label="Position x"]', (e) => e.value).catch(() => null);
const checks = {};

await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { await r.removeEntry("ws2", {recursive:true}); } catch {} const h = await r.getDirectoryHandle("ws2", {create:true}); await window.__cartoon.devSetWorkspace(h); });
await sleep(400);
await page.click('button[type="submit"]');
await page.waitForSelector("header");
await sleep(800);

// 1. Add box -> appears in hierarchy, selected in inspector
await btn("Box");
await sleep(300);
let t = await text();
checks.boxAdded = t.toLowerCase().includes("selected: box");
checks.initialX = await posX();

// 2. Edit X via inspector, undo restores
const xi = await page.$('input[aria-label="Position x"]');
await xi.click({ clickCount: 3 });
await page.keyboard.type("3");
await sleep(150);
checks.xAfterEdit = await posX();
await page.click("body", { offset: { x: 700, y: 5 } }).catch(() => {});
await btn("Undo");
await sleep(150);
checks.xAfterUndo = await posX();
await btn("Redo");
await sleep(150);
checks.xAfterRedo = await posX();

// 3. Delete + undo
await btn("Delete");
await sleep(200);
checks.deleted = (await text()).includes("Nothing selected");
await btn("Undo");
await sleep(200);
checks.hierarchyHasBoxAfterUndo = (await text()).includes("■ Box");

// 4. Import errors
const input = await page.$('input[type="file"]');
await input.uploadFile(dir + "/notes.txt");
await sleep(400);
checks.rejectsTxt = (await text()).includes("only .glb, .gltf or .vrm");
await input.uploadFile(dir + "/not-a-model.glb");
await sleep(600);
checks.rejectsGarbage = (await text()).includes("not a valid GLB");

// 5. Import valid GLB
await input.uploadFile(dir + "/triangle.glb");
await sleep(1000);
t = await text();
checks.modelListed = t.includes("triangle") && t.includes("1 morph targets");
checks.modelPlaced = t.includes("◆ triangle");
const scaleX = await page.$eval('input[aria-label="Scale x"]', (e) => e.value).catch(() => null);
checks.autoFitScale = scaleX; // expect 0.05 (40 tall -> 2)

await page.screenshot({ path: dir + "/p2-model.png" });

// 6. Gizmo drag: select box, drag along projected X axis, expect X to change
await btn("■ Box");
await page.keyboard.press("Escape").catch(() => {});
await btn("■ Box");
await sleep(300);
const before = Number(await posX());
const box = await page.$eval("canvas", (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
// Camera (6,5,8) looking at the origin: project the world X axis to screen.
const cam = [6, 5, 8], norm = (v) => { const l = Math.hypot(...v); return v.map((a) => a / l); };
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const f = norm(cam.map((a) => -a)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
const proj = (p) => { const d = p.map((a, i) => a - cam[i]); const z = d[0]*f[0]+d[1]*f[1]+d[2]*f[2];
  const k = (box.h / 2) / Math.tan((50 * Math.PI) / 360);
  return [ (d[0]*r[0]+d[1]*r[1]+d[2]*r[2]) / z * k, -(d[0]*u[0]+d[1]*u[1]+d[2]*u[2]) / z * k ]; };
// box was moved to x=3 earlier (redo) so projected origin offset:
const o = proj([before, 0.5, 0]);
const ax = proj([before + 1, 0.5, 0]);
const axDir = norm([ax[0] - o[0], ax[1] - o[1], 0]);
const sx = cx + o[0], sy = cy + o[1];
let dragged = false, tried = [];
for (const k of [40, 55, 70, 85, 100]) {
  const px = sx + axDir[0] * k, py = sy + axDir[1] * k;
  await page.mouse.move(px, py); await sleep(80);
  await page.mouse.down(); await sleep(80);
  await page.mouse.move(px + axDir[0] * 50, py + axDir[1] * 50, { steps: 8 }); await sleep(80);
  await page.mouse.up(); await sleep(250);
  const after = Number(await posX());
  tried.push([k, after]);
  if (Math.abs(after - before) > 0.05) { dragged = true; break; }
}
checks.gizmoDragChangedX = dragged;
checks.gizmoTried = tried;
if (dragged) {
  const afterDrag = Number(await posX());
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control");
  await sleep(200);
  checks.gizmoDragUndoneInOneStep = Math.abs(Number(await posX()) - before) < 0.001;
  checks.afterDragX = afterDrag;
}
await page.screenshot({ path: dir + "/p2-gizmo.png" });

const code = report(checks, errors);
await browser.close();
process.exit(code);
