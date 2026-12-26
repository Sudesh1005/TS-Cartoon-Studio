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

const checks = {};


const state = () => page.evaluate(() => { const t = window.__cartoon.three; const types = new Set(); t.scene.traverse((o) => { if (o.isMesh && o.material && o.castShadow) types.add((Array.isArray(o.material) ? o.material[0] : o.material).type); }); return { tone: t.gl.toneMapping, env: !!t.scene.environment, exposure: t.gl.toneMappingExposure, types: [...types] }; });
const setRange = (label, v) => page.evaluate((l, v) => { const row = [...document.querySelectorAll("label")].find((x) => x.textContent.trim().startsWith(l)); const r = row.querySelector('input[type="range"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(r, String(v)); r.dispatchEvent(new Event("input", { bubbles: true })); r.dispatchEvent(new Event("change", { bubbles: true })); }, label, v);

await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { await r.removeEntry("ws8", { recursive: true }); } catch {} await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws8", { create: true })); });
await sleep(400);
await page.click('button[type="submit"]');
await page.waitForSelector("header"); await sleep(800);
await btn("Tree", "button"); await sleep(600);
await btn("Scene", '[role="tab"]'); await sleep(400);

const cartoon = await state();
checks.startsCartoon = cartoon.tone === 0 && cartoon.env === false && cartoon.types.includes("MeshToonMaterial") && !cartoon.types.includes("MeshStandardMaterial");

// ---- style select only changes the style
await pick("Look style", "realistic"); await sleep(700);
const real = await state();
checks.realisticTone = real.tone === 4;
checks.realisticLight = real.env === true;
checks.realisticMaterials = real.types.includes("MeshStandardMaterial") && !real.types.includes("MeshToonMaterial");

// ---- exposure slider reaches the renderer
await setRange("Exposure", 1.5); await sleep(500);
checks.exposureApplied = Math.abs((await state()).exposure - 1.5) < 0.01;

// ---- back to cartoon
await pick("Look style", "cartoon"); await sleep(700);
const cart2 = await state();
checks.backToCartoon = cart2.tone !== 4 && cart2.env === false && cart2.types.includes("MeshToonMaterial");

// ---- preset button: realistic + lighting + no ink line; undo restores
await btn("Realistic preset"); await sleep(700);
const preset = await state();
checks.presetRealistic = preset.tone === 4 && preset.env && Math.abs(preset.exposure - 0.85) < 0.01;
checks.presetTurnedOffInk = await page.evaluate(() => { const row = [...document.querySelectorAll("label")].find((x) => x.textContent.trim().startsWith("Ink outline")); return row.querySelector("input").checked === false; });
checks.gradePreviewShown = await page.evaluate(() => !![...document.querySelectorAll("div")].find((d) => getComputedStyle(d).backgroundImage.includes("radial-gradient") && d.className.includes("pointer-events-none")));

// ---- Claude command
const r1 = await page.evaluate(async () => { const m = await import("/src/lib/commands/execute.ts"); return JSON.stringify(m.runRawCommands([{ type: "set_look", preset: "realistic" }, { type: "set_look", vignette: 0.5, exposure: 1 }])); });
await sleep(700);
const viaCmd = await state();
checks.commandApplied = JSON.parse(r1).applied === true && viaCmd.tone === 4 && Math.abs(viaCmd.exposure - 1) < 0.01;

// ---- survives reload
await page.screenshot({ path: dir + "/p12-realistic.png" });
await sleep(3500);
await page.reload({ waitUntil: "networkidle0" }); await sleep(800);
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws8")); });
await sleep(800);
await page.evaluate(() => [...document.querySelectorAll("ul button")].find((b) => b.textContent.includes("My First Story")).click());
await page.waitForSelector("header"); await sleep(3000);
const again = await state();
checks.persisted = again.tone === 4 && again.types.includes("MeshStandardMaterial");

const code = report(checks, errors);
await browser.close();
process.exit(code);
