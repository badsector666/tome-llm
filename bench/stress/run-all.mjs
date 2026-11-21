/** Run every stress round and print one line each. `--full` adds the 20k-file scale run. Exit code 1 if any round fails. */
import { spawnSync } from "child_process";
import path from "path";
const dir = path.dirname(new URL(import.meta.url).pathname);
const full = process.argv.includes("--full");
const ROUNDS = [
  ["1 budget pressure", "round1-budget.mjs", []],
  ["2 hostile source", "round2-hostile-source.mjs", []],
  ["3 scale", "round3-scale.mjs", full ? ["1000", "5000", "20000"] : ["1000", "5000"]],
  ["4 concurrency & corruption", "round4-concurrency.mjs", []],
  ["5 filesystem hostility", "round5-filesystem.mjs", []],
  ["6 hostile input (CLI/MCP)", "round6-input.mjs", []],
  ["7 ranking properties", "round7-properties.mjs", []],
  ["8 real-world differential", "round8-realworld.mjs", ["1500"]],
  ["9 incremental ≡ fresh", "round9-consistency.mjs", ["40"]],
  ["10 python real-world", "round10-python.mjs", ["800"]],
  ["11 diff-aware focus", "round11-diff.mjs", ["40"]],
];
let failed = 0;
for (const [name, file, args] of ROUNDS) {
  const t = Date.now();
  const p = spawnSync(process.execPath, [path.join(dir, file), ...args], { encoding: "utf8", maxBuffer: 1 << 26, timeout: 600000 });
  const summary = (p.stdout + p.stderr).split("\n").find((l) => /checks?, \d+ violation/.test(l)) ?? "(no summary: crashed?)";
  const ok = p.status === 0;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  round ${name.padEnd(28)} ${((Date.now() - t) / 1000).toFixed(0).padStart(4)}s  ${summary.replace(/^\[.*?\]\s*/, "")}`);
}
process.exit(failed ? 1 : 0);
