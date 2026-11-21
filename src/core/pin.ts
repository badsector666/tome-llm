/** Pin: bodies of the best-matching symbols inside a set of files, under a token budget. */

import { loadSnapshot } from "../snapshot/store.ts";
import { queryTokens } from "./query.ts";
import { buildIndex, idfWeights, symbolScore } from "./score.ts";
import { sliceSymbol } from "./slice.ts";

const PER_SYMBOL_CAP = 160; // tokens per body
const TOP_SYMBOL_CAP = 320; // the single best match may be longer
const MIN_ROOM = 20;
const MAX_FILES = 16;

export type Pinned = { context: string; used: number; paths: string[]; hash: string };

/** `files` in rank order. Returns null when there is no snapshot. */
export function pinBodies(root: string, query: string, files: string[], budget: number): Pinned | null {
  const snap = loadSnapshot(root);
  if (!snap) return null;
  const tokens = queryTokens(query);
  const out: Pinned = { context: "", used: 0, paths: [], hash: snap.hash };
  if (!tokens.length || budget < MIN_ROOM) return out;

  const w = idfWeights(buildIndex(snap), tokens);
  const order = files.slice(0, MAX_FILES);
  const candidates = Object.values(snap.symbols)
    .filter((s) => order.includes(s.path) && s.kind !== "class") // a class body is its methods; pin those
    .map((s) => ({ s, score: symbolScore(s.name, tokens, w), rank: order.indexOf(s.path) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.rank - b.rank);

  const blocks: string[] = [];
  for (const [n, { s }] of candidates.entries()) {
    const room = budget - out.used;
    if (room < MIN_ROOM) break;
    const cap = n === 0 ? TOP_SYMBOL_CAP : PER_SYMBOL_CAP;
    const r = sliceSymbol(root, `${s.path}:${s.name}`, Math.min(cap, room));
    if (!r.ok) continue;
    blocks.push(r.text);
    out.used += r.used + 1;
    if (!out.paths.includes(s.path)) out.paths.push(s.path);
  }
  out.context = blocks.join("\n\n");
  return out;
}
