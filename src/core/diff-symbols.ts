/** Which symbols did a set of changed lines touch? Innermost symbol per line; lines outside every symbol are "top level". */

import type { SymbolLoc } from "./types.ts";

export type Touched = SymbolLoc & { changed: number };

const overlap = (s: SymbolLoc, hunks: [number, number][]) =>
  hunks.reduce((n, [a, b]) => n + Math.max(0, Math.min(s.end, b) - Math.max(s.start, a) + 1), 0);
const inside = (inner: SymbolLoc, outer: SymbolLoc) => inner !== outer && inner.start >= outer.start && inner.end <= outer.end;

export function touchedSymbols(syms: SymbolLoc[], hunks: [number, number][], fileLines: number): { touched: Touched[]; topLevel: number } {
  const clipped = hunks.map(([a, b]) => [a, Math.min(b, fileLines)] as [number, number]);
  const total = clipped.reduce((n, [a, b]) => n + Math.max(0, b - a + 1), 0);
  const cand = syms.map((s) => ({ s, n: overlap(s, clipped) })).filter((c) => c.n > 0);
  const maximalInside = (outer: SymbolLoc) => {
    const kids = cand.filter((c) => inside(c.s, outer));
    return kids.filter((k) => !kids.some((o) => o !== k && inside(k.s, o.s)));
  };
  const touched: Touched[] = [];
  for (const c of cand) {
    const own = c.n - maximalInside(c.s).reduce((n, k) => n + k.n, 0); // lines changed directly in this symbol, not in a member of it
    if (own > 0) touched.push({ ...c.s, changed: own });
  }
  const outermost = cand.filter((c) => !cand.some((o) => inside(c.s, o.s)));
  const topLevel = Math.max(0, total - outermost.reduce((n, c) => n + c.n, 0));
  return { touched: touched.sort((a, b) => a.start - b.start), topLevel };
}
