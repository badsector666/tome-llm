/** Fit an oversized skeleton into a token room by keeping the entries that best answer the query. */

import { estimateTokens } from "./tokens.ts";
import { symbolScore } from "./score.ts";
import type { SkeletonEntry } from "../extract/skeleton.ts";

const NO_WEIGHTS = new Map<string, number>();

function render(path: string, entries: SkeletonEntry[], keep: Set<number>): string {
  const lines = entries.filter((_, i) => keep.has(i)).map((e) => e.sig);
  const hidden = entries.length - keep.size;
  return [path, ...lines, ...(hidden > 0 ? [`…+${hidden}`] : [])].join("\n");
}

/** Best-matching entries first (source order breaks ties), emitted in source order; null if nothing fits. */
export function trimByRelevance(
  path: string,
  entries: SkeletonEntry[],
  room: number,
  tokens: string[]
): string | null {
  const order = entries
    .map((e, i) => ({ i, s: tokens.length ? symbolScore(e.name, tokens, NO_WEIGHTS) : 0 }))
    .sort((a, b) => b.s - a.s || a.i - b.i);
  const keep = new Set<number>();
  let spent = estimateTokens(path) + 4; // path line + the "…+N" marker
  for (const { i } of order) {
    const cost = estimateTokens(entries[i].sig) + 1;
    if (spent + cost > room) continue; // a shorter, lower-ranked entry may still fit
    keep.add(i);
    spent += cost;
  }
  while (keep.size && estimateTokens(render(path, entries, keep)) > room) {
    keep.delete(order.filter((o) => keep.has(o.i)).pop()!.i); // estimator isn't perfectly additive: drop the weakest
  }
  return keep.size ? render(path, entries, keep) : null;
}
