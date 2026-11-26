/** Run every stress round and print one line each. `--full` adds the 20k-file scale run. Exit code 1 if any round fails. */
import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const full = process.argv.includes("--full");
const quick = process.env.TOME_STRESS_QUICK === "1";
const tiny = process.env.TOME_STRESS_TINY === "1";
const jobs = Math.max(1, Number(process.env.TOME_STRESS_JOBS ?? 2));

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
const QUICK_ARGS = {
  "round3-scale.mjs": ["500"],
  "round8-realworld.mjs": ["200"],
  "round9-consistency.mjs": ["10"],
  "round10-python.mjs": ["100"],
  "round11-diff.mjs": ["10"],
};
const TINY_ARGS = {
  "round3-scale.mjs": ["100"],
  "round8-realworld.mjs": ["50"],
  "round9-consistency.mjs": ["5"],
  "round10-python.mjs": ["25"],
  "round11-diff.mjs": ["5"],
};
const TINY_SKIP = new Set(["round1-budget.mjs", "round2-hostile-source.mjs", "round4-concurrency.mjs", "round7-properties.mjs", "round8-realworld.mjs", "round11-diff.mjs"]);

const results = new Array(ROUNDS.length);
let next = 0;
async function worker() {
  while (true) {
    const i = next++;
    if (i >= ROUNDS.length) return;
    const [name, file, base] = ROUNDS[i];
    if (tiny && TINY_SKIP.has(file)) { results[i] = { name, ok: true, secs: "0", summary: "skipped (tiny mode)" }; continue; }
    const args = tiny ? (TINY_ARGS[file] ?? base) : quick ? (QUICK_ARGS[file] ?? base) : base;
    const t = Date.now();
    const p = await new Promise((resolve) => {
      const c = spawn(process.execPath, [path.join(dir, file), ...args], { env: { ...process.env, TOME_STRESS_JOBS: String(jobs) } });
      let out = "";
      c.stdout.on("data", (d) => (out += d));
      c.stderr.on("data", (d) => (out += d));
      const timer = setTimeout(() => c.kill("SIGKILL"), 600000);
      c.on("close", (status) => { clearTimeout(timer); resolve({ status, out }); });
    });
    const lines = p.out.split("\n");
    const summary = lines.find((l) => /checks?, \d+ violation/.test(l)) ?? "(no summary: crashed?)";
    const details = lines.filter((l) => /^\s+✗|^\s+\d+×/.test(l)).slice(0, 4).join(" | ");
    const crash = p.status === 0 ? "" : lines.filter((l) => /error|Error|not found|No such/.test(l)).slice(0, 3).join(" | ");
    results[i] = { name, ok: p.status === 0, secs: ((Date.now() - t) / 1000).toFixed(0), summary: (summary + (details ? "  " + details : "") + (crash ? "  " + crash : "")).replace(/^\[.*?\]\s*/, "") };
  }
}
await Promise.all(Array.from({ length: Math.min(jobs, ROUNDS.length) }, worker));

let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  console.log(`${r.ok ? "PASS" : "FAIL"}  round ${r.name.padEnd(28)} ${r.secs.padStart(4)}s  ${r.summary}`);
}
process.exit(failed ? 1 : 0);
