/** Local usage log (.tome/stats.jsonl): tokens delivered per tool call. Best effort, never throws, capped in size. */

import { appendFileSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { estimateTokens } from "../core/tokens.ts";
import { getTomeDir } from "../snapshot/paths.ts";
import { writeAtomic } from "../snapshot/fsutil.ts";

export type Call = { ts: number; tool: string; lane?: string; inTok: number; outTok: number };
const MAX_BYTES = 1_000_000;
export const statsFile = (root: string) => join(getTomeDir(root), "stats.jsonl");

export function logCall(root: string, tool: string, args: unknown, result: unknown): void {
  try {
    const out = typeof result === "string" ? result : JSON.stringify(result);
    const rec: Call = { ts: Date.now(), tool, lane: (result as any)?.lane, inTok: estimateTokens(JSON.stringify(args ?? {})), outTok: estimateTokens(out ?? "") };
    const f = statsFile(root);
    try { if (statSync(f).size > MAX_BYTES) writeAtomic(f, readFileSync(f, "utf8").split("\n").slice(-2000).join("\n")); } catch { /* no file yet */ }
    appendFileSync(f, JSON.stringify(rec) + "\n");
  } catch { /* stats must never break a tool call */ }
}

export function readCalls(root: string): Call[] {
  try {
    return readFileSync(statsFile(root), "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as Call]; } catch { return []; } });
  } catch { return []; }
}
