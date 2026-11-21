/** A/B/C choices: the model answers with a letter instead of retyping a ref. Kept per session in .tome/lane.json so two agents on one repo never overwrite each other. */

import { readFileSync } from "fs";
import { join } from "path";
import { getTomeDir } from "../snapshot/paths.ts";
import { writeAtomic } from "../snapshot/fsutil.ts";

const LETTERS = ["A", "B", "C"];
const TTL_MS = 6 * 3600_000;
type Store = Record<string, { ts: number; map: Record<string, string> }>;
const file = (root: string) => join(getTomeDir(root), "lane.json");

/** TOME_SESSION wins; the MCP server sets it to its own pid; a CLI agent shares its parent process (the agent) across calls. */
export const session = (): string => process.env.TOME_SESSION ?? `ppid${process.ppid}`;

function load(root: string): Store {
  try {
    const s = JSON.parse(readFileSync(file(root), "utf8"));
    return s && typeof s === "object" && !Array.isArray(s) ? s : {};
  } catch { return {}; }
}

export function saveChoices(root: string, refs: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  refs.slice(0, LETTERS.length).forEach((r, i) => (map[LETTERS[i]] = r));
  const now = Date.now();
  const store = Object.fromEntries(Object.entries(load(root)).filter(([, v]) => now - v.ts < TTL_MS));
  store[session()] = { ts: now, map };
  try { writeAtomic(file(root), JSON.stringify(store)); } catch { /* best effort: refs still work spelled out */ }
  return map;
}

/** "A" → this session's stored ref; anything else passes through unchanged. */
export function resolveRef(root: string, ref: string): string {
  if (!/^[A-C]$/i.test(ref)) return ref;
  return load(root)[session()]?.map?.[ref.toUpperCase()] ?? ref;
}
