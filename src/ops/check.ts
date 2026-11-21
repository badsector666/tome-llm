/** Run a project script (test, typecheck, check, lint, build) and return a capped digest: verdict, first failures, where they are. */

import { spawnSync } from "child_process";
import { clipToTokens } from "../core/tokens.ts";
import { projectInfo } from "../agents/render.ts";
import { symbolAt } from "./locate.ts";
import { commandFor } from "./detect-script.ts";

export const SCRIPTS = ["test", "typecheck", "check", "lint", "build"];
const BAD = /\b(fail(ed|ure|s)?|error|panic|exception|assert\w*)\b|✗|✘|×/i;
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

export function runCheck(root: string, script = "test", maxTokens = 300): { ok: boolean; text: string } {
  if (!SCRIPTS.includes(script)) return { ok: false, text: `script must be one of ${SCRIPTS.join(", ")}` };
  const c = commandFor(root, script, projectInfo(root).runner);
  if (!c) return { ok: false, text: `no "${script}" script or standard command found (package.json, Makefile, Cargo.toml, go.mod, pytest)` };
  const t0 = Date.now();
  const r = spawnSync(c.cmd, c.args, { cwd: root, encoding: "utf8", timeout: 120_000, maxBuffer: 20_000_000, env: { ...process.env, NO_COLOR: "1", CI: "1" } });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const lines = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.replace(ANSI, "").split("\n").map((l) => l.trimEnd()).filter(Boolean);
  if (r.status === 0) return { ok: true, text: `PASS ${script} (${secs}s)` };
  const bad = [...new Set(lines.filter((l) => BAD.test(l)))].slice(0, 10);
  const spots = [...new Set(bad.map((l) => symbolAt(root, l)).filter(Boolean))].slice(0, 4);
  const why = r.error ? `could not run: ${r.error.message}` : r.signal ? `killed by ${r.signal} (timeout?)` : `exit ${r.status}`;
  const body = [`FAIL ${script} ${why} (${secs}s)`, ...(spots.length ? [`at: ${spots.join("  ")}`] : []), ...bad, "…", ...lines.slice(-6)].join("\n");
  return { ok: false, text: clipToTokens(body, maxTokens) };
}
