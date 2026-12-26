import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { report } from "../report.mjs";
const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).split("\\").join("/").replace(/[\/]+$/, "");
const require = createRequire(ROOT + "/package.json");
const puppeteer = require("puppeteer-core");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = {}; const errors = [];
const browser = await puppeteer.launch({ executablePath: (process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"), headless: true, args: ["--no-sandbox"], defaultViewport: { width: 2400, height: 900 } });
const page = await browser.newPage();
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });

await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
checks.titleBranded = (await page.title()) === "TS Cartoon Studio";
checks.dashboardBranded = (await page.evaluate(() => document.querySelector("h1")?.textContent ?? "")) === "TS Cartoon Studio";
await page.evaluate(async () => { const r = await navigator.storage.getDirectory(); try { await r.removeEntry("wsui", { recursive: true }); } catch {} await window.__cartoon.devSetWorkspace(await r.getDirectoryHandle("wsui", { create: true })); });
await sleep(400); await page.click('button[type="submit"]'); await page.waitForSelector("header"); await sleep(800);
checks.logoBranded = (await page.evaluate(() => document.querySelector("header button")?.textContent ?? "")).includes("TS Cartoon Studio");

// Measure the toolbar at many widths: nothing may overflow, wrap or overlap.
const measure = () => page.evaluate(() => {
  const h = document.querySelector("header");
  const hb = h.getBoundingClientRect();
  const bad = [];
  for (const el of h.querySelectorAll("button, span[role=status], nav")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.right > hb.right + 1 || r.left < hb.left - 1) bad.push("outside:" + (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 14));
    if (el.tagName === "BUTTON" && r.height > 48) bad.push("wrapped:" + el.textContent.trim().slice(0, 14));
  }
  // buttons must not overlap each other
  const btns = [...h.querySelectorAll("button")].map((b) => b.getBoundingClientRect()).filter((r) => r.width && r.height);
  for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
    const a = btns[i], b = btns[j];
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push("overlap");
  }
  return { overflow: h.scrollWidth > h.clientWidth + 1, height: Math.round(hb.height), bad: [...new Set(bad)], buttons: btns.length, hasMore: !!h.querySelector("button[aria-haspopup=menu]") };
});
const widths = [2400, 1920, 1600, 1366, 1100, 900, 700, 520];
const results = {};
for (const w of widths) {
  await page.setViewport({ width: w, height: 900 }); await sleep(450);
  results[w] = await measure();
}
checks.noOverflowAnyWidth = widths.every((w) => !results[w].overflow);
checks.noBadLayoutAnyWidth = widths.every((w) => results[w].bad.length === 0);
checks.heightStable = widths.every((w) => results[w].height === 56);
checks.fullAtVeryWide = !results[2400].hasMore;
checks.moreAppearsWhenNarrow = results[1100].hasMore && results[700].hasMore;
checks.widths = Object.fromEntries(widths.map((w) => [w, `${results[w].hasMore ? "more" : "full"} ${results[w].bad.join(",")}`]));

// the More menu works
await page.setViewport({ width: 1366, height: 900 }); await sleep(500);
const openMenu = async (sel) => { await page.click(sel); await sleep(250); };
await openMenu("header button[aria-haspopup=menu]");
checks.menuOpens = await page.evaluate(() => !!document.querySelector("[data-menu-panel]"));
checks.menuHasSaveAsAndZip = await page.evaluate(() => { const t = document.querySelector("[data-menu-panel]")?.textContent ?? ""; return t.includes("Save a copy as") && t.includes("Export ZIP"); });
await page.evaluate(() => [...document.querySelectorAll("[data-menu-panel] button")].find((b) => b.textContent.includes("Save a copy as")).click()); await sleep(300);
checks.saveAsDialogFromMenu = await page.evaluate(() => !!document.querySelector("form input") && document.querySelector("form input").value.endsWith(" copy"));
await page.keyboard.press("Escape");
await page.evaluate(() => [...document.querySelectorAll("form button")].find((b) => b.textContent === "Cancel")?.click()); await sleep(200);
await openMenu("header button[aria-haspopup=menu]");
await page.keyboard.press("Escape"); await sleep(200);
checks.escapeClosesMenu = await page.evaluate(() => !document.querySelector("[data-menu-panel]"));
await openMenu("header button[aria-haspopup=menu]");
await page.mouse.click(600, 500); await sleep(200);
checks.outsideClickClosesMenu = await page.evaluate(() => !document.querySelector("[data-menu-panel]"));

// narrow: tab drop-down switches workspace, panels toggle from More
await page.setViewport({ width: 700, height: 900 }); await sleep(500);
checks.tabsAreDropdown = await page.evaluate(() => !document.querySelector("nav[aria-label=Workspaces]"));
await page.evaluate(() => [...document.querySelectorAll("header button[aria-haspopup=menu]")][0].click()); await sleep(250);
await page.evaluate(() => [...document.querySelectorAll("[data-menu-panel] button")].find((b) => b.textContent.includes("Voice")).click()); await sleep(500);
checks.dropdownSwitchesWorkspace = await page.evaluate(() => [...document.querySelectorAll("header button[aria-haspopup=menu]")][0].textContent.includes("Voice"));
const menus = await page.$$("header button[aria-haspopup=menu]");
await menus[menus.length - 1].click(); await sleep(250);
const leftBefore = await page.evaluate(() => !!document.querySelector("aside[aria-label='Assets and scenes']"));
await page.evaluate(() => [...document.querySelectorAll("[data-menu-panel] button")].find((b) => b.textContent.includes("Assets")).click()); await sleep(300);
const leftAfter = await page.evaluate(() => !!document.querySelector("aside[aria-label='Assets and scenes']"));
checks.panelToggleInMore = leftBefore !== leftAfter;

// back to wide: everything returns
await page.setViewport({ width: 2400, height: 900 }); await sleep(500);
checks.restoresWhenWide = !(await measure()).hasMore;
checks.tabsReturn = await page.evaluate(() => !!document.querySelector("nav[aria-label=Workspaces]") && document.querySelector("nav[aria-label=Workspaces]").innerText.includes("Lip Sync"));

const code = report(checks, errors);
await browser.close();
process.exit(code);
