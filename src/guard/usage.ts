/** Which tools each session actually used, and which loaded tools have gone idle. Pure; every input may be missing or junk. */

export type Usage = { sessions: string[]; tools: Record<string, string[]> }; // tools: name → sessions that called it
export type Proposal = { tool: string; reason: string };

const KEEP = 60, MIN_SESSIONS = 6;
/** Never proposed, however idle: the core loop, and subagents/plan mode whose absence changes how the host works. */
export const NEVER_PRUNE = new Set(["Bash", "BashOutput", "KillShell", "Read", "Edit", "Write", "MultiEdit", "Grep", "Glob", "LS", "TodoWrite", "Task", "ExitPlanMode", "SlashCommand"]);
/** Built-ins that cost a definition in every session and are often never touched. */
export const OPTIONAL = ["NotebookEdit", "NotebookRead", "WebFetch", "WebSearch"];

export const emptyUsage = (): Usage => ({ sessions: [], tools: {} });

/** Defensive load: anything that is not the expected shape becomes empty usage. */
export function sanitize(v: any): Usage {
  if (!v || !Array.isArray(v.sessions) || typeof v.tools !== "object" || !v.tools) return emptyUsage();
  const tools: Record<string, string[]> = {};
  for (const [k, ss] of Object.entries(v.tools)) if (Array.isArray(ss)) tools[k] = ss.filter((x) => typeof x === "string");
  return { sessions: v.sessions.filter((x: unknown) => typeof x === "string"), tools };
}

/** Record that `session` exists (and used `tool`, if given). Returns true when anything changed. */
export function note(u: Usage, session: string, tool?: string): boolean {
  let changed = false;
  if (!u.sessions.includes(session)) { u.sessions = [...u.sessions, session].slice(-KEEP); changed = true; }
  if (tool) {
    const ss = (u.tools[tool] ??= []);
    if (!ss.includes(session)) { ss.push(session); u.tools[tool] = ss.slice(-KEEP); changed = true; }
  }
  return changed;
}

/** Idle tools: candidates unused in each of the last `min` sessions. Fewer sessions than `min` → nothing to say yet. */
export function proposals(u: Usage, extra: string[] = [], min = MIN_SESSIONS): Proposal[] {
  if (u.sessions.length < min) return [];
  const recent = new Set(u.sessions.slice(-min));
  const cands = new Set([...OPTIONAL, ...Object.keys(u.tools).filter((t) => t.startsWith("mcp__")), ...extra]);
  const out: Proposal[] = [];
  for (const t of [...cands].sort()) {
    if (NEVER_PRUNE.has(t) || (u.tools[t] ?? []).some((s) => recent.has(s))) continue;
    const before = (u.tools[t] ?? []).length;
    out.push({ tool: t, reason: before ? `used in ${before} older session${before > 1 ? "s" : ""}, none of the last ${min}` : `never used in ${u.sessions.length} sessions` });
  }
  return out;
}
