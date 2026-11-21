/** Environment facts learned from failures: a command that fails, then a variant of the same tool that works. Pure core. */

import type { Call } from "./calls.ts";

export type Fact = { bad: string; good: string; sessions: string[]; last: number };
export type Facts = Record<string, Fact>;

const WRAP = new Set(["python", "python3", "py", "npx", "bunx", "bun", "node", "uv", "poetry", "run", "exec", "-m", "sh", "bash", "pipx", "pnpm", "yarn", "npm", "x", "dlx", "env"]);
const MAX_FACTS = 12, NEED_SESSIONS = 2, LOOKAHEAD = 8;

/** "cd a && python -m pytest -x tests" → { intent: "pytest", prefix: "python -m pytest" }. null for anything not an invocation. */
export function invocation(cmd: string): { intent: string; prefix: string } | null {
  const seg = cmd.split(/&&|\|\||;|\|/).map((s) => s.trim()).filter((s) => s && !/^(cd|export|source|set)\b/.test(s))[0];
  if (!seg) return null;
  const toks = seg.split(" ").filter((t) => !/^[A-Z_]+=/.test(t));
  const at = toks.findIndex((t, i) => i < 5 && !WRAP.has(t) && !t.startsWith("-"));
  return at < 0 ? null : { intent: toks[at].replace(/^.*\//, ""), prefix: toks.slice(0, at + 1).join(" ") };
}

/** Pairs (failed, then worked within a few calls) over a session's calls → facts, merged into `facts`. Returns true when anything changed. */
export function learn(calls: Call[], facts: Facts, session: string, now = Date.now()): boolean {
  const bash = calls.map((c, i) => ({ c, i })).filter((x) => x.c.tool === "Bash" && x.c.cmd);
  let changed = false;
  for (const f of bash.filter((x) => !x.c.ok)) {
    const fi = invocation(f.c.cmd!);
    if (!fi) continue;
    const s = bash.find((x) => x.i > f.i && x.i <= f.i + LOOKAHEAD && x.c.ok && invocation(x.c.cmd!)?.intent === fi.intent && invocation(x.c.cmd!)!.prefix !== fi.prefix);
    if (!s) continue;
    const good = invocation(s.c.cmd!)!.prefix, key = `${fi.prefix} → ${good}`;
    const e = (facts[key] ??= { bad: fi.prefix, good, sessions: [], last: now });
    if (!e.sessions.includes(session)) { e.sessions.push(session); changed = true; }
    e.last = now;
  }
  const keys = Object.keys(facts).sort((a, b) => facts[b].last - facts[a].last);
  for (const k of keys.slice(MAX_FACTS)) { delete facts[k]; changed = true; }
  return changed;
}

/** One line per fact confirmed by enough sessions; "" when there is nothing to say. */
export function render(facts: Facts): string {
  return Object.values(facts)
    .filter((f) => f.sessions.length >= NEED_SESSIONS)
    .map((f) => `use \`${f.good}\`, not \`${f.bad}\` (failed here, worked in ${f.sessions.length} sessions)`)
    .join("\n");
}
