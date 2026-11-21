/** Import-graph helpers for ranking: resolve specifiers to snapshot paths and spread score. */

import type { Snapshot } from "./types.ts";
import { languageOf } from "../extract/lang.ts";

/** Resolve an import specifier to a file in the snapshot via the importing file's language, or null. */
export function resolveImport(snap: Snapshot, from: string, imp: string): string | null {
  return languageOf(from)?.resolveImport(snap, from, imp) ?? null;
}

/**
 * Files imported by (and, weaker, two hops from) a scored file inherit part of its score.
 * Takes the best importer rather than the sum, so hub files (types, utils) don't swamp real matches.
 */
export function boostByImports(snap: Snapshot, scores: Map<string, number>): void {
  const boost = new Map<string, number>();
  const add = (p: string, n: number) => boost.set(p, Math.max(boost.get(p) || 0, n));
  for (const [p, sc] of scores) {
    for (const imp of snap.imports[p] || []) {
      const hit = resolveImport(snap, p, imp);
      if (!hit) continue;
      add(hit, Math.floor(sc * 0.35));
      for (const imp2 of snap.imports[hit] || []) {
        const hit2 = resolveImport(snap, hit, imp2);
        if (hit2) add(hit2, Math.floor(sc * 0.1));
      }
    }
  }
  // max, not sum: a dependency that also matches must not leapfrog the importer that answers the query better.
  for (const [p, b] of boost) {
    const own = scores.get(p) || 0;
    scores.set(p, Math.max(own, b) + 0.15 * Math.min(own, b));
  }
}
