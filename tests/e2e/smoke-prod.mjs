// Smoke test of the PRODUCTION build (what Render serves): npm run build, then npm run test:prod
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { report } from "./report.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "package.json"));
const puppeteer = require("puppeteer-core");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 4180;
const base = `http://localhost:${PORT}`;
const checks = {}; const errors = [];

const server = spawn("npx", ["vite", "preview", "apps/web", "--port", String(PORT), "--strictPort"], { cwd: root, shell: true, stdio: "ignore" });
for (let i = 0; i < 40; i++) { try { if ((await fetch(base)).ok) break; } catch {} await sleep(300); }

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--no-sandbox"], defaultViewport: { width: 1400, height: 900 } });
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  const failedReq = [];
  page.on("requestfailed", (r) => failedReq.push(r.url()));
  page.on("response", (r) => { if (r.status() >= 400) failedReq.push(r.status() + " " + r.url()); });

  await page.goto(base + "/", { waitUntil: "networkidle0" });
  const text = (await page.evaluate(() => document.body.innerText)).toLowerCase();
  checks.dashboardShown = text.includes("cartoon studio") && text.includes("new project");
  checks.noDevHook = await page.evaluate(() => typeof window.__cartoon === "undefined");
  checks.noFailedRequests = failedReq.length === 0;
  if (failedReq.length) checks.failedRequests = failedReq.slice(0, 5);
  checks.webglAvailable = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"));
  checks.webCodecs = await page.evaluate(() => typeof VideoEncoder === "function" && typeof AudioEncoder === "function");
  checks.fileSystemAccess = await page.evaluate(() => typeof window.showDirectoryPicker === "function");
  checks.audioApi = await page.evaluate(() => typeof AudioContext === "function" && !!navigator.mediaDevices?.getUserMedia);

  // a deep link / refresh must still load the app (Render rewrite rule does the same)
  const deep = await page.goto(base + "/some/deep/link", { waitUntil: "networkidle0" });
  checks.spaFallback = deep.status() === 200 && (await page.evaluate(() => document.body.innerText)).toLowerCase().includes("new project");

  // production bundles are split and not absurd
  const html = await (await fetch(base + "/")).text();
  const scripts = [...html.matchAll(/src="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
  const sizes = await Promise.all(scripts.map(async (s) => (await (await fetch(base + s)).arrayBuffer()).byteLength));
  checks.entryScriptMB = +(sizes.reduce((a, b) => a + b, 0) / 1048576).toFixed(2);
  checks.entryUnder2MB = checks.entryScriptMB < 2;
} finally {
  await browser.close();
  spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
}
process.exit(report(checks, errors));
