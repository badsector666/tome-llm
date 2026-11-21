/** Ranking: identifier-word coverage + IDF-weighted path/symbol matches + import distance + recency. */

import { boostByImports, resolveImport } from "./imports.ts";
import { queryTokens, wordsOf } from "./query.ts";
import { buildIndex, idfWeights, relevance, mayMatch, roleFactor, symbolScore, SRC_PRIOR, MIN_RELEVANCE } from "./score.ts";
import type { Snapshot } from "./types.ts";

export type Scored = { path: string; score: number };

const dirOf = (p: string) => p.slice(0, p.lastIndexOf("/"));

/**
 * Deterministic secondary signal for same-named symbols, ≤3 points so it only breaks near-ties.
 * Precomputes the queried area's import edges and the words of each directory's file names.
 */
export function makeTiebreak(snap: Snapshot, tokens: string[], seed: ReadonlySet<string>) {
  const dirWords = new Map<string, Set<string>>();
  for (const p of Object.keys(snap.tree)) {
    if (snap.tree[p]?.kind !== "file") continue;
    const d = dirOf(p);
    const set = dirWords.get(d) ?? new Set<string>();
    for (const w of wordsOf(p.split("/").pop() || p)) set.add(w);
    dirWords.set(d, set);
  }
  const imported = new Set<string>();
  for (const from of seed) {
    for (const spec of snap.imports[from] || []) {
      const hit = resolveImport(snap, from, spec);
      if (hit) imported.add(hit);
    }
  }
  return (path: string, name?: string): number => {
    let s = 0;
    const own = wordsOf(path.split("/").pop() || path);
    s += Math.min(1.5, 0.75 * tokens.filter((t) => own.includes(t)).length); // path/name matches the query
    if (imported.has(path)) s += 1.5; // imported by the queried area
    if (name) {
      const sym = snap.symbols[`${path}:${name}`];
      if (sym) {
        s += 0.5; // a definition here, not merely a mention in docs
        s += Math.max(0, 0.5 - (name.split(".").length - 1) * 0.25); // shallower scope wins
      }
    }
    const siblings = dirWords.get(dirOf(path));
    if (siblings && tokens.some((t) => own.includes(t)) && tokens.some((t) => !own.includes(t) && siblings.has(t))) s += 1.5; // near the file another query word names
    return Math.min(3, s);
  };
}

export function rankScored(
  snap: Snapshot,
  query: string,
  seed: string[] = [],
  recent: string[] = [],
  limit = 10,
  exclude: ReadonlySet<string> = new Set(),
  prefilter = true // false: analyse every file (brute force; exists so tests can prove the pre-filter loses nothing)
): Scored[] {
  const tokens = queryTokens(query);
  const seedSet = new Set(seed);
  const recentSet = new Set(recent);
  const index = buildIndex(snap);
  const w = idfWeights(index, tokens);
  const tie = makeTiebreak(snap, tokens, seedSet);

  const scores = new Map<string, number>();
  for (const f of index) {
    const isSeed = seedSet.has(f.path), isRecent = recentSet.has(f.path);
    if (prefilter && tokens.length && !isSeed && !isRecent && !mayMatch(f, tokens)) continue; // cannot match: skip the word analysis
    const rel = relevance(f, tokens, w, isSeed, isRecent);
    const pl = f.path.toLowerCase();
    const prior = (pl.startsWith("src/") ? SRC_PRIOR : 0) - (pl.endsWith(".md") || pl === "package.json" ? 5 : 0);
    // with a query, the baseline alone must not pull unrelated files into the budget
    const factor = isSeed ? 1 : roleFactor(f.path, tokens); // recency never excuses a test or side-directory file
    if (tokens.length ? rel >= MIN_RELEVANCE : rel + prior > 0) {
      let best: string | undefined, bestScore = -1;
      for (const n of f.names) {
        const sc = symbolScore(n, tokens, w);
        if (sc > bestScore) { bestScore = sc; best = n; }
      }
      scores.set(f.path, (rel + prior) * factor + (tokens.length ? tie(f.path, best) : 0));
    }
  }
  boostByImports(snap, scores);
  for (const p of exclude) scores.delete(p);

  if (scores.size === 0 && tokens.length) {
    for (const f of index) {
      if (!exclude.has(f.path) && tokens.some((t) => f.path.toLowerCase().includes(t))) scores.set(f.path, 10);
    }
  }

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([path, score]) => ({ path, score }));
}

export function rankPaths(
  snap: Snapshot,
  query: string,
  seed: string[] = [],
  recent: string[] = []
): string[] {
  return rankScored(snap, query, seed, recent).map((r) => r.path);
}
