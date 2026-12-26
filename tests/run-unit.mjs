// Runs every tests/unit/*.test.ts with tsx. Fails on a non-zero exit code or any "FAIL" line.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "unit");
let bad = 0;
for (const f of readdirSync(dir).filter((x) => x.endsWith(".test.ts")).sort()) {
  const r = spawnSync(process.execPath, ["--import", "tsx", path.join(dir, f)], { encoding: "utf8", cwd: path.dirname(dir) });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  const pass = (out.match(/^(PASS|ok )/gm) ?? []).length;
  const fails = out.split("\n").filter((l) => /^FAIL|FAILED/.test(l));
  const failed = r.status !== 0 || fails.length > 0;
  console.log(`${failed ? "✗" : "✓"} ${f}  (${pass} checks passed)`);
  if (failed) {
    bad++;
    console.log(fails.join("\n") || out.slice(-1500));
  }
}
console.log(bad ? `\n${bad} test file(s) failed` : "\nAll unit tests passed");
process.exit(bad ? 1 : 0);
