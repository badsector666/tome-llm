/** Git-aware delta since the last recorded position. */

import { gitDelta, gitLogPaths } from "../adapters/git.ts";
import type { GitDelta } from "../adapters/git.ts";
import { loadHistory } from "./history.ts";

export function sinceLastPosition(
  root: string = process.cwd(),
  gd: GitDelta = gitDelta(root)
): {
  dirty: string[];
  recentCommits: string[];
  lastFocus: string[];
  lastQuery?: string;
  ageMs?: number;
} {
  const last = loadHistory(root).at(-1);
  return {
    dirty: gd.changed || [],
    recentCommits: gitLogPaths(root, 10),
    lastFocus: last?.focus || [],
    lastQuery: last?.query,
    ageMs: last ? Date.now() - last.ts : undefined,
  };
}

/** One-line delta for injection into headers (reuses a git delta you already have). */
export function deltaLine(root: string, gd: GitDelta = gitDelta(root)): string {
  const last = loadHistory(root).at(-1);
  const parts: string[] = [];
  if (gd.changed.length) parts.push(`dirty:${gd.changed.slice(0, 5).join(",")}`);
  if (last?.focus.length) parts.push(`prev:${last.focus.slice(0, 4).join(",")}`);
  if (last?.query) parts.push(`q:${last.query.slice(0, 24)}`);
  return parts.length ? `since ${parts.join(" ")}` : "";
}
