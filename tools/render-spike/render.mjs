// Render spike: deterministic frame-by-frame render in headless Chrome -> MP4.
// Works on a local PC (GPU) and on GitHub Actions (CPU / SwiftShader).
//
// Env:
//   CHROME_PATH  path to chrome executable (auto-detected if omitted)
//   FORCE_CPU=1  force software WebGL (simulates GitHub Actions locally)
//   VIDEO_SECONDS, FPS, WIDTH, HEIGHT  render settings

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";

const require = createRequire(import.meta.url);
const ffmpegPath = require("ffmpeg-static");
const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(here, "public");
const outDir = path.join(here, "out");
fs.mkdirSync(outDir, { recursive: true });

const SECONDS = Number(process.env.VIDEO_SECONDS || 3);
const FPS = Number(process.env.FPS || 30);
const WIDTH = Number(process.env.WIDTH || 1280);
const HEIGHT = Number(process.env.HEIGHT || 720);
const FORCE_CPU = process.env.FORCE_CPU === "1";
const frames = Math.round(SECONDS * FPS);

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error("Chrome not found. Set CHROME_PATH.");
  return found;
}

// Tiny static server: serves public/ and three.js from node_modules.
// require.resolve("three") -> <pkg>/build/three.cjs, so the package root is two levels up.
const threeDir = path.resolve(path.dirname(require.resolve("three")), "..");
const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript" };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  let file;
  if (url.pathname.startsWith("/vendor/three/")) {
    file = path.join(threeDir, url.pathname.replace("/vendor/three/", ""));
    if (!file.startsWith(threeDir)) return res.writeHead(403).end();
  } else {
    file = path.join(pub, url.pathname === "/" ? "scene.html" : url.pathname);
    if (!file.startsWith(pub)) return res.writeHead(403).end();
  }
  fs.readFile(file, (err, data) => {
    if (err) return res.writeHead(404).end("not found");
    res.writeHead(200, { "content-type": mime[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const args = ["--no-sandbox", "--disable-dev-shm-usage", "--ignore-gpu-blocklist"];
if (FORCE_CPU) args.push("--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader");

const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: true,
  args,
  defaultViewport: { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 },
});

const outFile = path.join(outDir, "spike.mp4");
const ff = spawn(
  ffmpegPath,
  [
    "-y", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast",
    "-crf", "20", "-movflags", "+faststart", outFile,
  ],
  { stdio: ["pipe", "ignore", "pipe"] },
);
let ffErr = "";
ff.stderr.on("data", (d) => (ffErr += d));
const ffDone = new Promise((resolve, reject) => {
  ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error("ffmpeg failed:\n" + ffErr.slice(-800)))));
  ff.stdin.on("error", () => {});
});

try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("[page error]", e.message));
  await page.goto(`http://127.0.0.1:${port}/scene.html?w=${WIDTH}&h=${HEIGHT}`);
  await page.waitForFunction("window.__ready === true", { timeout: 30000 });
  console.log("WebGL renderer:", await page.evaluate("window.__gpu"));
  console.log(`Rendering ${frames} frames (${SECONDS}s @ ${FPS}fps, ${WIDTH}x${HEIGHT}) ...`);

  const t0 = performance.now();
  for (let i = 0; i < frames; i++) {
    await page.evaluate((t) => window.renderFrame(t), i / FPS);
    const png = await page.screenshot({ type: "png" });
    if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
    if (i % 30 === 0) console.log(`  frame ${i}/${frames}`);
  }
  ff.stdin.end();
  await ffDone;
  const secs = (performance.now() - t0) / 1000;
  const size = (fs.statSync(outFile).size / 1024).toFixed(0);
  console.log(`DONE: ${outFile} (${size} KB) in ${secs.toFixed(1)}s -> ${(frames / secs).toFixed(1)} frames/s`);
  console.log(`Estimate for a 60s video at this speed: ${((60 * FPS) / (frames / secs) / 60).toFixed(1)} min`);
} finally {
  await browser.close();
  server.close();
}
