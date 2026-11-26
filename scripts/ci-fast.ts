/** Reproduce the CI fast gate locally: every command must finish under 60s. */
import { readdirSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

// Interrupted runs leave throwaway projects behind; they slow every later filesystem scan.
for (const name of readdirSync(tmpdir())) {
  if (/^tome-(test|fuzz|fs|extract)-/.test(name)) {
    try { rmSync(join(tmpdir(), name), { recursive: true, force: true }); } catch { /* in use */ }
  }
}

const COMMANDS: [string, string[]][] = [
  ["check-loc", ["bun", "run", "check-loc"]],
  ["test", ["bun", "src/cli/main.ts", "check", "test"]],
  ["stress", ["bun", "run", "stress"]],
  ["bench", ["bun", "run", "bench"]],
  ["bench:oracle", ["bun", "run", "bench:oracle"]],
  ["bench:lang", ["bun", "run", "bench:lang"]],
  ["fuzz:quick", ["bun", "run", "fuzz:quick"]],
  ["build", ["bun", "run", "build"]],
];

let failed = 0;
for (const [name, cmd] of COMMANDS) {
  const t = Date.now();
  const r = Bun.spawnSync(cmd, { cwd: process.cwd(), stdout: "pipe", stderr: "pipe", timeout: 60_000, env: { ...process.env, NO_COLOR: "1", CI: "1" } });
  const secs = ((Date.now() - t) / 1000).toFixed(1);
  const ok = r.exitCode === 0;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(14)} ${secs.padStart(5)}s`);
  if (!ok) {
    const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.split("\n").filter(Boolean).slice(-12);
    for (const line of out) console.log(`  ${line}`);
  }
}
process.exit(failed ? 1 : 0);
