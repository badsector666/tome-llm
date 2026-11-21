/** Position history — compound memory between turns. */

import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { getTomeDir } from "../snapshot/paths.ts";
import { writeAtomic, withLock } from "../snapshot/fsutil.ts";
import type { Position } from "./types.ts";

const HIST = "history.json";
const MAX = 12;

export type HistoryEntry = {
  ts: number;
  snapshotHash: string;
  focus: string[];
  query?: string;
  usedTokens?: number;
};

/** Keep only well-formed entries: a hand-edited or older history file must never crash a query. */
function sanitize(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: HistoryEntry[] = [];
  for (const e of raw) {
    if (typeof e !== "object" || e === null || !Array.isArray((e as HistoryEntry).focus)) continue;
    const h = e as HistoryEntry;
    out.push({
      ts: typeof h.ts === "number" ? h.ts : 0,
      snapshotHash: typeof h.snapshotHash === "string" ? h.snapshotHash : "",
      focus: h.focus.filter((f): f is string => typeof f === "string"),
      query: typeof h.query === "string" ? h.query : undefined,
      usedTokens: typeof h.usedTokens === "number" ? h.usedTokens : undefined,
    });
  }
  return out.slice(-MAX);
}

export function loadHistory(root: string = process.cwd()): HistoryEntry[] {
  const p = join(getTomeDir(root), HIST);
  if (!existsSync(p)) return [];
  try {
    return sanitize(JSON.parse(readFileSync(p, "utf8")));
  } catch {
    return [];
  }
}

/** Atomic and serialised: concurrent writers neither tear the file nor overwrite each other's entries. */
export function pushHistory(root: string, entry: HistoryEntry): HistoryEntry[] {
  const dir = getTomeDir(root);
  return withLock(join(dir, "history.lock"), () => {
    const next = [...loadHistory(root), entry].slice(-MAX);
    writeAtomic(join(dir, HIST), JSON.stringify(next));
    return next;
  });
}

/** Distinct goals actually typed into `tome task`/`focus`, newest first: a holdout corpus grown from real use. */
export function exportGoals(root: string = process.cwd()): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const h of loadHistory(root).slice().reverse()) {
    const q = h.query?.trim();
    if (!q || seen.has(q)) continue;
    seen.add(q);
    out.push(q);
  }
  return out;
}

/** Paths that appeared in recent focus (for ranking bias). */
export function recentFocusPaths(root: string, n = 3): string[] {
  const set = new Set<string>();
  for (const h of loadHistory(root).slice(-n)) for (const f of h.focus) set.add(f);
  return [...set];
}

export function recordFromPosition(
  root: string,
  pos: Position,
  query?: string,
  usedTokens?: number
): void {
  pushHistory(root, {
    ts: Date.now(),
    snapshotHash: pos.snapshotHash,
    focus: pos.focus,
    query,
    usedTokens,
  });
}
