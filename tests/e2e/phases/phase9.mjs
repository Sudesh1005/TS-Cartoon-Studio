import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { report } from "../report.mjs";
const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).split("\\").join("/").replace(/[\/]+$/, "");
import fs from "node:fs";
const require = createRequire(ROOT + "/package.json");
const puppeteer = require("puppeteer-core");
const { zipSync, strToU8 } = require("fflate");

const dir = ROOT + "/tests/e2e/.work";
const dl = dir + "/downloads";
fs.rmSync(dl, { recursive: true, force: true });
fs.mkdirSync(dl, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A malicious ZIP (zip-slip) and a non-project ZIP
fs.writeFileSync(dir + "/evil.zip", zipSync({
  "Evil/project.json": strToU8(JSON.stringify({ schemaVersion: 1, id: "x", name: "Evil", createdAt: "a", updatedAt: "a", settings: { fps: 30, aspect: "16:9", resolution: "720p" }, assets: [], scenes: [] })),
  "Evil/../../escape.txt": strToU8("pwned"),
}));
fs.writeFileSync(dir + "/notproject.zip", zipSync({ "readme.txt": strToU8("hi") }));

const browser = await puppeteer.launch({
  executablePath: (process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"),
  headless: true,
  args: ["--no-sandbox", "--ignore-gpu-blocklist"],
  defaultViewport: { width: 2400, height: 860 },
});
const page = await browser.newPage();
const cdp = await page.createCDPSession();
await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dl.replace(/\//g, "\\"), eventsEnabled: true });
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
page.on("dialog", (d) => d.dismiss());

const text = async () => (await page.evaluate(() => document.body.innerText)).toLowerCase();
const btn = async (label) => {
  const h = await page.evaluateHandle((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().toLowerCase().startsWith(t.toLowerCase())), label);
  const el = h.asElement();
  if (!el) throw new Error("no button: " + label);
  await el.click();
};
// Read a file/dir from the OPFS workspace "ws1"
const opfs = (fn, ...args) => page.evaluate(async (src, args) => {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("ws1", { create: true });
  return await new Function("root", "args", `return (async()=>{${src}})()`)(root, args);
}, fn, args);
const checks = {};

// ---------- 1. fresh start: choose workspace ----------
await page.goto("http://localhost:5173/", { waitUntil: "networkidle0" });
checks.startsNeedingFolder = (await text()).includes("choose folder");
await page.evaluate(async () => {
  const h = await (await navigator.storage.getDirectory()).getDirectoryHandle("ws1", { create: true });
  await window.__cartoon.devSetWorkspace(h);
});
await sleep(400);
checks.workspaceShown = (await text()).includes("ws1");

// ---------- 2. create project -> folder structure on disk ----------
await page.$eval("input", (e) => e.focus());
await btn("create project");
await page.waitForSelector("header", { timeout: 8000 });
await sleep(500);
checks.folders = await opfs(`
  const p = await (await root.getDirectoryHandle("Projects")).getDirectoryHandle("My First Story");
  const names = []; for await (const [n] of p.entries()) names.push(n); return names.sort();`);

// ---------- 3. edit + autosave ----------
await btn("Box"); await sleep(200);
await sleep(3400); // autosave debounce is 2.5s
checks.autosaveStatus = (await text()).includes("saved");
checks.projectJsonHasBox = await opfs(`
  const f = await (await (await root.getDirectoryHandle("Projects")).getDirectoryHandle("My First Story")).getFileHandle("project.json");
  const j = JSON.parse(await (await f.getFile()).text()); return j.scenes[0].objects.length;`);

// ---------- 4. import a model -> copied into Characters/ + registered ----------
const fileInput = await page.$('input[type="file"]');
await fileInput.uploadFile(dir + "/triangle.glb");
await sleep(1200);
await sleep(3000);
checks.modelFileOnDisk = await opfs(`
  const c = await (await (await root.getDirectoryHandle("Projects")).getDirectoryHandle("My First Story")).getDirectoryHandle("Characters");
  const n = []; for await (const [x] of c.entries()) n.push(x); return n;`);
checks.assetsInJson = await opfs(`
  const f = await (await (await root.getDirectoryHandle("Projects")).getDirectoryHandle("My First Story")).getFileHandle("project.json");
  return JSON.parse(await (await f.getFile()).text()).assets.map(a=>a.path);`);

// ---------- 5. remove model while used -> blocked ----------
await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label")?.startsWith("Remove"))?.click());
await sleep(300);
checks.removeBlockedWhileUsed = (await text()).includes("cannot remove");

// ---------- 6. reload: persisted workspace + open project restores everything ----------
await page.reload({ waitUntil: "networkidle0" });
await sleep(800);
let t = await text();
checks.afterReload_workspaceRemembered = t.includes("ws1");
checks.afterReload_projectListed = t.includes("my first story");
await page.evaluate(() => [...document.querySelectorAll("ul button")].find((b) => b.textContent.includes("My First Story")).click());
await page.waitForSelector("header", { timeout: 8000 });
await sleep(1000);
t = await text();
checks.reopen_hierarchyBoxAndModel = t.includes("■ box") && t.includes("◆ triangle");
checks.reopen_modelInfo = t.includes("1 morph targets");

// ---------- 7. Save As ----------
await btn("Save As");
await sleep(200);
await page.keyboard.down("Control"); await page.keyboard.press("a"); await page.keyboard.up("Control");
await page.keyboard.type("Story B");
await page.keyboard.press("Enter");
await sleep(2000);
checks.saveAsFolder = await opfs(`
  const p = await root.getDirectoryHandle("Projects"); const n=[]; for await (const [x] of p.entries()) n.push(x); return n.sort();`);
checks.saveAsCopiedModel = await opfs(`
  const c = await (await (await root.getDirectoryHandle("Projects")).getDirectoryHandle("Story B")).getDirectoryHandle("Characters");
  const n = []; for await (const [x] of c.entries()) n.push(x); return n;`);
checks.saveAsProjectName = await opfs(`
  const f = await (await (await root.getDirectoryHandle("Projects")).getDirectoryHandle("Story B")).getFileHandle("project.json");
  return JSON.parse(await (await f.getFile()).text()).name;`);

// ---------- 8. Export ZIP ----------
await btn("Export ZIP");
await sleep(2500);
checks.zipDownloaded = fs.readdirSync(dl);

// ---------- 9. back to dashboard, restore from ZIP ----------
await btn("▶ TS Cartoon Studio");
await page.waitForSelector("form", { timeout: 8000 });
await sleep(800);
const zipInput = (await page.$$('input[type="file"]'))[0];
await zipInput.uploadFile(dl + "/" + fs.readdirSync(dl)[0]);
await page.waitForSelector("header", { timeout: 10000 });
await sleep(1200);
t = await text();
checks.zipRestoredAndOpened = t.includes("■ box") && t.includes("◆ triangle");
checks.projectFoldersAfterZip = await opfs(`
  const p = await root.getDirectoryHandle("Projects"); const n=[]; for await (const [x] of p.entries()) n.push(x); return n.sort();`);

// ---------- 10. hostile ZIPs ----------
await btn("▶ TS Cartoon Studio");
await page.waitForSelector("form", { timeout: 8000 });
await sleep(600);
const before = await opfs(`const p = await root.getDirectoryHandle("Projects"); const n=[]; for await (const [x] of p.entries()) n.push(x); return n.length;`);
let zi = (await page.$$('input[type="file"]'))[0];
await zi.uploadFile(dir + "/evil.zip");
await sleep(1200);
checks.evilZipRejected = (await text()).includes("unsafe file path");
checks.evilZipLeftNothingBehind = (await opfs(`const p = await root.getDirectoryHandle("Projects"); const n=[]; for await (const [x] of p.entries()) n.push(x); return n.length;`)) === before;
zi = (await page.$$('input[type="file"]'))[0];
await zi.uploadFile(dir + "/notproject.zip");
await sleep(1000);
checks.nonProjectZipRejected = (await text()).includes("does not contain a project.json");

// ---------- 11. damaged project.json ----------
await opfs(`
  const d = await (await root.getDirectoryHandle("Projects")).getDirectoryHandle("Story B");
  const w = await (await d.getFileHandle("project.json")).createWritable(); await w.write("{ not json"); await w.close();`);
await page.reload({ waitUntil: "networkidle0" });
await sleep(800);
t = await text();
checks.damagedListed = t.includes("damaged project.json");

await page.screenshot({ path: dir + "/p9-dashboard.png" });
const code = report(checks, errors);
await browser.close();
process.exit(code);
