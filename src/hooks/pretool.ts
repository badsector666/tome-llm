/** PreToolUse decision for Claude Code: block the two most expensive habits (whole-file Write over existing code, whole-file Read of big files) and say what to do instead. Pure; fails open. Thresholds are in tokens. */

import { existsSync, readFileSync } from "fs";
import { isAbsolute, join, relative } from "path";
import { estimateTokens } from "../core/tokens.ts";
import { logCall } from "../stats/log.ts";

export type HookPayload = { tool_name?: string; cwd?: string; tool_input?: { file_path?: string; offset?: number; limit?: number } };
export type Decision = { block: boolean; message: string };

const ALLOW: Decision = { block: false, message: "" };
const num = (v: string | undefined, d: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

export function decide(p: HookPayload, env: Record<string, string | undefined> = process.env): Decision {
  if (env.TOME_HOOKS === "off") return ALLOW;
  const file = p.tool_input?.file_path;
  if (!file || (p.tool_name !== "Write" && p.tool_name !== "Read")) return ALLOW;
  const abs = isAbsolute(file) ? file : join(p.cwd ?? process.cwd(), file);
  if (!existsSync(abs)) return ALLOW; // new files are fine
  let tokens: number;
  try { tokens = estimateTokens(readFileSync(abs, "utf8")); } catch { return ALLOW; }
  const shown = p.cwd ? relative(p.cwd, abs) || file : file;
  if (p.tool_name === "Write" && tokens > num(env.TOME_HOOK_WRITE_TOKENS, 600))
    return { block: true, message: `tome: ${shown} is ~${tokens} tokens; a whole-file Write costs them all. Use \`tome edit ${shown}:<symbol>\` (only the new body) or \`tome replace ${shown} --old X --new Y\`.` };
  const ranged = p.tool_input?.offset !== undefined || p.tool_input?.limit !== undefined;
  if (p.tool_name === "Read" && !ranged && tokens > num(env.TOME_HOOK_READ_TOKENS, 3000))
    return { block: true, message: `tome: ${shown} is ~${tokens} tokens. Use \`tome slice ${shown}:<symbol>\` or \`tome focus "<task>"\`, or Read again with offset and limit.` };
  return ALLOW;
}

/** Entry used by `tome hook pretool`: stdin JSON in; exit 2 + stderr blocks; any internal error allows. Blocks are logged so thresholds can be tuned from `tome stats`. */
export function runPretool(stdin: string): number {
  try {
    const p: HookPayload = JSON.parse(stdin);
    const d = decide(p);
    if (d.block) { logCall(p.cwd ?? process.cwd(), `hook_block_${p.tool_name}`, {}, d.message); console.error(d.message); return 2; }
  } catch { /* fail open */ }
  return 0;
}
