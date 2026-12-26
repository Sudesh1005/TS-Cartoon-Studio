#!/usr/bin/env node
/**
 * Render a Cartoon Studio project folder to MP4 without opening the editor.
 * It opens the app in render mode in headless Chrome (the same scene code as the editor and the
 * in-browser export), pulls each frame, and encodes with FFmpeg. Runs on your PC or on GitHub Actions.
 *
 *   node tools/render-cli/render.mjs <project folder> [--out file.mp4] [--draft]
 *        [--res 720p|1080p] [--fps 24|30|60] [--scenes id,id] [--software] [--png] [--chrome path]
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const puppeteer = require("puppeteer-core");
const ffmpegPath = process.env.FFMPEG_PATH || require("ffmpeg-static");
const { zipSync } = require("fflate");

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, "../../apps/web/dist");

// ---------- arguments ----------
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const folder = args.find((a, i) => !a.startsWith("--") && !["--out", "--res", "--fps", "--scenes", "--chrome"].includes(args[i - 1] ?? ""));
if (!folder || flag("help")) {
  console.log("Usage: node tools/render-cli/render.mjs <project folder> [--out file.mp4] [--draft] [--res 720p|1080p] [--fps 24|30|60] [--scenes id,id] [--software] [--png] [--chrome path]");
  process.exit(folder ? 0 : 1);
}
const projectDir = path.resolve(folder);
if (!fs.existsSync(path.join(projectDir, "project.json"))) fail(`No project.json in ${projectDir}. Give the project folder (the one that holds project.json).`);
if (!fs.existsSync(path.join(dist, "index.html"))) fail(`The web app is not built. Run:  npm run build -w apps/web   (looked in ${dist})`);

const res = flag("draft") ? "720p" : opt("res");
const fps = flag("draft") ? "24" : opt("fps");
const out = path.resolve(opt("out") ?? path.join(projectDir, "Exports", `${path.basename(projectDir)}.mp4`));
fs.mkdirSync(path.dirname(out), { recursive: true });

function fail(msg) {
  console.error("ERROR: " + msg);
  process.exit(1);
}

// ---------- zip the project (without Exports/) ----------
function collect(dir, base = "") {
  const files = {};
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (base === "" && e.name === "Exports") continue;
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) Object.assign(files, collect(path.join(dir, e.name), rel));
    else files[rel] = [new Uint8Array(fs.readFileSync(path.join(dir, e.name))), { level: 0 }];
  }
  return files;
}
const zip = Buffer.from(zipSync(collect(projectDir)));
console.log(`Project: ${projectDir} (${(zip.length / 1e6).toFixed(1)} MB)`);

// ---------- static server for the built app + the project ----------
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".png": "image/png", ".glb": "model/gltf-binary" };
const server = http.createServer((req, resp) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/__project.zip") {
    resp.writeHead(200, { "content-type": "application/zip", "content-length": zip.length });
    return resp.end(zip);
  }
  let file = path.join(dist, decodeURIComponent(url.pathname));
  if (!file.startsWith(dist)) { resp.writeHead(403); return resp.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, "index.html");
  resp.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(resp);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

// ---------- Chrome ----------
function findChrome() {
  const c = [
    opt("chrome"),
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  return c.find((p) => fs.existsSync(p));
}
const chrome = findChrome();
if (!chrome) fail("Chrome was not found. Install Google Chrome, or pass --chrome <path> / set CHROME_PATH.");
const software = flag("software") || process.env.FORCE_CPU === "1";
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ["--no-sandbox", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required", ...(software ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : [])],
  defaultViewport: { width: 800, height: 600 },
});
console.log(`Chrome: ${chrome}${software ? " (software rendering)" : ""}`);

let ff;
const cleanup = async () => {
  try { await browser.close(); } catch { /* closed */ }
  server.close();
};
process.on("SIGINT", async () => { await cleanup(); process.exit(130); });

try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("[page error]", e.message));
  page.on("console", (m) => { if (m.type() === "error") console.error("[page]", m.text()); });
  const q = new URLSearchParams({ render: "1" });
  if (res) q.set("res", res);
  if (fps) q.set("fps", fps);
  if (opt("scenes")) q.set("scenes", opt("scenes"));
  await page.goto(`http://127.0.0.1:${port}/?${q}`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__render, { timeout: 60000 });
  const info = await Promise.race([
    page.evaluate(() => window.__render.ready),
    new Promise((_, rej) => setTimeout(() => rej(new Error("Timed out loading the project (5 min).")), 300000)),
  ]);
  console.log(`Plan: ${info.width}x${info.height} @ ${info.fps} fps, ${info.totalFrames} frames, ${info.seconds.toFixed(1)} s, ${info.scenes.length} scene(s)`);

  // ---- audio
  const wav = await page.evaluate(() => window.__render.audio());
  const wavPath = path.join(path.dirname(out), `.audio-${process.pid}.wav`);
  if (wav) fs.writeFileSync(wavPath, Buffer.from(wav, "base64"));
  console.log(wav ? "Audio mixed." : "No audio in this video.");

  // ---- ffmpeg
  const ffArgs = [
    "-y", "-hide_banner", "-loglevel", "error",
    "-f", "image2pipe", "-framerate", String(info.fps), "-c:v", flag("png") ? "png" : "mjpeg", "-i", "-",
    ...(wav ? ["-i", wavPath] : []),
    // The pictures are full-range sRGB JPEG/PNG; players expect limited-range BT.709 H.264.
    "-vf", "scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p",
    "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-r", String(info.fps),
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
    ...(wav ? ["-c:a", "aac", "-b:a", "160k", "-shortest"] : []),
    "-movflags", "+faststart",
    out,
  ];
  ff = spawn(ffmpegPath, ffArgs, { stdio: ["pipe", "inherit", "inherit"] });
  const ffDone = new Promise((resolve, reject) => {
    ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with code ${code}`))));
    ff.on("error", reject);
  });
  ff.stdin.on("error", () => undefined);

  // ---- frames
  const mime = flag("png") ? "image/png" : "image/jpeg";
  const t0 = Date.now();
  let lastLog = 0;
  for (let i = 0; i < info.totalFrames; i++) {
    let b64;
    for (let attempt = 0; ; attempt++) {
      try {
        b64 = await page.evaluate((i, mime) => window.__render.frame(i, mime, 0.95), i, mime);
        break;
      } catch (e) {
        if (attempt >= 2) throw e;
        console.error(`Frame ${i} failed (${e.message}), retrying…`);
      }
    }
    if (!ff.stdin.write(Buffer.from(b64, "base64"))) await new Promise((r) => ff.stdin.once("drain", r));
    const now = Date.now();
    if (now - lastLog > 2000 || i === info.totalFrames - 1) {
      lastLog = now;
      const el = (now - t0) / 1000;
      const eta = i > 5 ? (el / (i + 1)) * (info.totalFrames - i - 1) : 0;
      console.log(`Frame ${i + 1}/${info.totalFrames} (${Math.round(((i + 1) / info.totalFrames) * 100)}%)  ${el.toFixed(0)}s elapsed${eta ? `, about ${eta.toFixed(0)}s left` : ""}`);
    }
  }
  ff.stdin.end();
  await ffDone;
  if (wav) fs.rmSync(wavPath, { force: true });
  const size = fs.statSync(out).size;
  console.log(`Done: ${out} (${(size / 1e6).toFixed(1)} MB) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  await cleanup();
  process.exit(0);
} catch (e) {
  console.error("ERROR: " + (e instanceof Error ? e.message : e));
  try { ff?.kill(); } catch { /* done */ }
  await cleanup();
  process.exit(1);
}
