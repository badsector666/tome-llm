/** Claude Code hooks for the guard: PostToolUse(+Failure) records and nudges, SessionStart states learned facts. Fail open. */

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync } from "fs";
import { join } from "path";
import { getTomeDir } from "../snapshot/paths.ts";
import { withLock, writeAtomic } from "../snapshot/fsutil.ts";
import { logCall } from "../stats/log.ts";
import { toCall } from "./calls.ts";
import type { Call } from "./calls.ts";
import { detect } from "./loop.ts";
import type { Fired } from "./loop.ts";
import { learn, render } from "./facts.ts";
import { note, sanitize } from "./usage.ts";
import type { Usage } from "./usage.ts";
import type { Facts } from "./facts.ts";

type Session = { calls: Call[]; fired: Fired };
const KEEP = 40, STALE_MS = 3 * 86_400_000;
const dir = (root: string) => join(getTomeDir(root), "guard");
const readJson = <T>(f: string, d: T): T => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return d; } };
const safeId = (s: unknown) => String(s ?? "anon").replace(/[^\w-]/g, "_").slice(0, 64);

export const loadUsage = (root: string): Usage => sanitize(readJson(join(dir(root), "usage.json"), null));
export const loadFacts = (root: string): Facts => readJson(join(dir(root), "facts.json"), {});

function sweep(d: string): void {
  try { for (const n of readdirSync(d)) if (n !== "facts.json" && n.endsWith(".json") && Date.now() - statSync(join(d, n)).mtimeMs > STALE_MS) unlinkSync(join(d, n)); } catch { /* best effort */ }
}

/** stdin JSON in; exit 2 + stderr hands a nudge to the model; anything internal fails open. TOME_GUARD=off disables. */
export function runPosttool(stdin: string, env: Record<string, string | undefined> = process.env): number {
  if (env.TOME_GUARD === "off") return 0;
  try {
    const p = JSON.parse(stdin), call = toCall(p), root = p.cwd ?? process.cwd();
    if (!call) return 0;
    const d = dir(root), id = safeId(p.session_id);
    let nudge = "";
    mkdirSync(d, { recursive: true });
    withLock(join(d, ".lock"), () => { // parallel tool calls run their hooks in parallel: serialize the read-modify-write
      const uf = join(d, "usage.json"), u = loadUsage(root);
      if (note(u, id, call.tool)) writeAtomic(uf, JSON.stringify(u));
      const file = join(d, `${id}.json`), s = readJson<Session>(file, { calls: [], fired: {} });
      s.calls = [...s.calls, call].slice(-KEEP);
      s.fired._since = (s.fired._since ?? Infinity) + 1;
      const n = detect(s.calls, s.fired);
      if (n) { s.fired[n.key] = (s.fired[n.key] ?? 0) + 1; s.fired._since = 0; nudge = n.message; }
      writeAtomic(file, JSON.stringify(s));
      const ff = join(d, "facts.json"), facts = readJson<Facts>(ff, {});
      if (learn(s.calls, facts, id)) writeAtomic(ff, JSON.stringify(facts));
      sweep(d);
    });
    if (nudge) { logCall(root, "guard_nudge", {}, nudge); console.error(nudge); return 2; }
  } catch { /* fail open */ }
  return 0;
}

/** SessionStart: stdout becomes context. Silent until a fact has been confirmed by enough sessions. */
export function runSession(stdin: string): number {
  try {
    const p = JSON.parse(stdin || "{}"), root = p.cwd ?? process.cwd();
    if (p.session_id) { // a session with no tool calls still counts toward "unused for N sessions"
      mkdirSync(dir(root), { recursive: true });
      withLock(join(dir(root), ".lock"), () => { const u = loadUsage(root); if (note(u, safeId(p.session_id))) writeAtomic(join(dir(root), "usage.json"), JSON.stringify(u)); });
    }
    const facts = existsSync(dir(root)) ? render(loadFacts(root)) : "";
    if (facts) console.log(`tome facts for this repo:\n${facts}`);
  } catch { /* fail open */ }
  return 0;
}
