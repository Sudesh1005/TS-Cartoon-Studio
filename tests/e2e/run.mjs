// Runs the browser tests (phases 2-10) against the dev server in real Chrome.
//   npm run test:e2e              all phases
//   npm run test:e2e -- 5 8       only phases 5 and 8
// Needs: Chrome (set CHROME_PATH if it is not in the default Windows location) and samples/RobotExpressive.glb
// (see samples/README.md). It starts the dev server itself unless one is already running on :5173.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const here = path.join(root, "tests/e2e");
const URL_ = "http://localhost:5173/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const up = async () => { try { return (await fetch(URL_)).ok; } catch { return false; } };

if (!existsSync(path.join(root, "samples/RobotExpressive.glb"))) {
  console.error("Missing samples/RobotExpressive.glb. Download it first (see samples/README.md).");
  process.exit(2);
}
rmSync(path.join(here, ".work"), { recursive: true, force: true });
mkdirSync(path.join(here, ".work"), { recursive: true });
cpSync(path.join(here, "fixtures"), path.join(here, ".work"), { recursive: true });

// Phase 10 talks to the real MCP bridge, so build it first (fast).
spawnSync("npm", ["run", "build:mcp"], { cwd: root, shell: true, stdio: "ignore" });

let server = null;
if (!(await up())) {
  server = spawn("npm", ["run", "dev:web"], { cwd: root, shell: true, stdio: "ignore" });
  for (let i = 0; i < 60 && !(await up()); i++) await sleep(500);
  if (!(await up())) { console.error("Dev server did not start."); process.exit(2); }
}

const wanted = process.argv.slice(2).map(String);
const phases = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, "ui"].filter((n) => !wanted.length || wanted.includes(String(n)));
let bad = 0;
for (const n of phases) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(here, `phases/${typeof n === "number" ? "phase" + n : n}.mjs`)], { encoding: "utf8", cwd: root, timeout: 280_000, maxBuffer: 50 * 1024 * 1024 });
  const secs = ((Date.now() - t0) / 1000).toFixed(0);
  const ok = r.status === 0;
  console.log(`${ok ? "✓" : "✗"} phase ${n}  (${secs}s)`);
  if (!ok) {
    bad++;
    const out = (r.stdout ?? "") + (r.stderr ?? "");
    console.log(out.split("\n").filter((l) => /FAILED|ERRORS|Error|false/.test(l)).slice(0, 12).join("\n") || out.slice(-800));
  }
}
if (server) spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
console.log(bad ? `\n${bad} phase(s) failed` : "\nAll browser tests passed");
process.exit(bad ? 1 : 0);
