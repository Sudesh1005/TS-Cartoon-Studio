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


const waitCaps = (n) => page.waitForFunction((k) => document.querySelectorAll("[data-caption]").length === k, { timeout: 5000 }, n);
const pixels = () => page.evaluate(() => { const c = document.querySelector('canvas[aria-label="Subtitle preview"]'); if (!c) return -1; const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; });

await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { await r.removeEntry("ws8", { recursive: true }); } catch {} await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws8", { create: true })); });
await sleep(400);
await page.click('button[type="submit"]');
await page.waitForSelector("header"); await sleep(800);

await btn("Subtitles"); await sleep(500);
checks.tabShown = (await text()).includes("burned into the video");
checks.noneYet = (await text()).includes("no subtitles yet");

// ---- script spread over the scene (Tamil)
await page.type('textarea[aria-label="Subtitle script"]', "நில கிணத்துக்குள்ள விழுந்துடுச்சு!\nஐயோ! என்ன ஆச்சு?\nவாங்க பார்க்கலாம்");
await btn("Spread over scene"); await sleep(500);
await waitCaps(3);
checks.threeOnTimeline = (await page.$$("[data-caption]")).length === 3;
checks.threeRows = (await page.$$("[data-caption-row]")).length === 3;
checks.tamilInTimeline = (await page.$eval("[data-caption]", (e) => e.textContent)).includes("நில");
checks.statusShown = (await text()).includes("3 subtitles added");

// ---- preview overlay draws text at t=0 and nothing after the last line ends
await sleep(500);
checks.previewDrawsAtStart = (await pixels()) > 200;
await seekTo(9.9);
await sleep(500);
const lastEnd = await page.$$eval("[data-caption-row] input[type=number]", (els) => Number(els[els.length - 1].value));
checks.lastLineEndsAtSceneEnd = Math.abs(lastEnd - 10) < 0.05;

// ---- edit a line's text and end time; undo restores it
await page.evaluate(() => { const ta = document.querySelector('[data-caption-row] textarea[aria-label="Subtitle text"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, "மாற்றிய வரி"); ta.dispatchEvent(new Event("input", { bubbles: true })); });
await sleep(400);
checks.textEdited = (await page.$eval("[data-caption]", (e) => e.textContent)).includes("மாற்றிய");
await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(400);
checks.undoRestored = (await page.$eval("[data-caption]", (e) => e.textContent)).includes("நில");

// ---- add at playhead, SRT import, delete
await btn("+ At playhead"); await sleep(400);
await waitCaps(4);
checks.addedAtPlayhead = (await page.$$("[data-caption]")).length === 4;
const srt = dir + "/subs.srt";
(await import("node:fs")).writeFileSync(srt, "1\n00:00:01,000 --> 00:00:02,500\nவணக்கம்\n\n2\n00:00:03,000 --> 00:00:04,000\nHello there\n\n3\n00:00:50,000 --> 00:00:52,000\nafter the scene\n");
await (await page.$('input[accept=".srt"]')).uploadFile(srt); await sleep(600);
await waitCaps(6);
checks.srtImportedTwoOfThree = (await page.$$("[data-caption]")).length === 6 && (await text()).includes("imported 2 subtitles");
await page.evaluate(() => [...document.querySelectorAll("[data-caption-row] button")].find((b) => b.textContent.trim() === "Delete").click());
await sleep(400);
checks.deleteOne = (await page.$$("[data-caption]")).length === 5;

// ---- style: bigger text changes the drawn pixels; project setting updated
await seekTo(1.5);
await sleep(400);
const before = await pixels();
await page.evaluate(() => { const r = [...document.querySelectorAll('section input[type="range"], aside input[type="range"], div input[type="range"]')].find((x) => x.closest("section")?.querySelector("h3")?.textContent.includes("Look")); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(r, "9"); r.dispatchEvent(new Event("input", { bubbles: true })); r.dispatchEvent(new Event("change", { bubbles: true })); });
await sleep(500);
const after = await pixels();
checks.biggerSizeDrawsMore = after > before;

await page.screenshot({ path: dir + "/p11-subtitles.png" });

// ---- persistence across reload
await sleep(3500);
await page.reload({ waitUntil: "networkidle0" }); await sleep(800);
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("ws8")); });
await sleep(800);
await page.evaluate(() => [...document.querySelectorAll("ul button")].find((b) => b.textContent.includes("My First Story")).click());
await page.waitForSelector("header"); await sleep(3000);
await btn("Subtitles"); await sleep(600);
checks.captionsPersisted = (await page.$$("[data-caption]")).length === 5;
checks.stylePersisted = Math.abs(Number(await page.evaluate(() => [...document.querySelectorAll('section input[type="range"], aside input[type="range"], div input[type="range"]')].find((x) => x.closest("section")?.querySelector("h3")?.textContent.includes("Look")).value)) - 9) < 0.05;

// ---- Claude commands: add_caption, set_caption_style, clear_captions through the same executor Claude uses
const run = (cmds) => page.evaluate(async (c) => { const m = await import("/src/lib/commands/execute.ts"); return JSON.stringify(m.runRawCommands(c)); }, cmds);
const r1 = await run([{ type: "clear_captions" }, { type: "add_caption", text: "Claude வரி", start: 0, end: 2 }, { type: "set_caption_style", position: 60, color: "#ffee00" }]);
await sleep(500);
checks.commandsRan = JSON.parse(r1).applied === true;
checks.claudeCaptionAdded = (await page.$$("[data-caption]")).length === 1 && (await text()).includes("claude");

const code = report(checks, errors);
await browser.close();
process.exit(code);
