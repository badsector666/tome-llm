/** Scoring primitives for ranking: lazy per-file word index, IDF weights, symbol and file scores. */

import { wordsOf, matchWord } from "./query.ts";
import { compoundMatch } from "./compound.ts";
export { roleFactor } from "./role.ts";
import type { Snapshot } from "./types.ts";

export const SRC_PRIOR = 8; // baseline for src/ files; alone it never counts as a match
export const MIN_RELEVANCE = 6; // a query match must contribute at least this much

// doc words are weaker evidence than names: a name is a promise, a comment is prose
const PATH_WORD = 30, STEM_WORD = 40, PHRASE = 60, DOC_WORD = 16, DOC_COVER = 0.5;
const SYM_COVER = 100, SYM_FULL = 80, SYM_EXACT = 60, FILE_COVER = 40;

/**
 * One file as ranking sees it. Word lists are computed on first use: a query only needs them for files
 * that can match at all (see mayMatch), so a 20k-file index costs a string join per file, not a word split per symbol.
 */
export class FileInfo {
  readonly path: string;
  readonly names: string[];
  readonly blob: string; // lowercase path + symbol names, for the cheap pre-filter
  private _pathWords?: string[];
  private _stemWords?: string[];
  private _words?: Set<string>;

  private _docWords?: Set<string>;

  constructor(path: string, names: string[], readonly doc = "") {
    this.path = path; this.names = names;
    this.blob = (path + " " + names.join(" ") + " " + doc).toLowerCase();
  }
  get docWords(): Set<string> { return (this._docWords ??= new Set(wordsOf(this.doc))); }
  get pathWords(): string[] { return (this._pathWords ??= wordsOf(this.path)); }
  get stemWords(): string[] {
    return (this._stemWords ??= wordsOf((this.path.split("/").pop() || this.path).replace(/\.[^.]+$/, "")));
  }
  get words(): Set<string> { return (this._words ??= new Set([...this.pathWords, ...this.names.flatMap(wordsOf)])); }
}
export type Weights = Map<string, number>;


const indexCache = new WeakMap<Snapshot, FileInfo[]>();

export function buildIndex(snap: Snapshot): FileInfo[] {
  const hit = indexCache.get(snap);
  if (hit) return hit;
  const names = new Map<string, string[]>();
  for (const sym of Object.values(snap.symbols)) {
    const list = names.get(sym.path);
    if (list) list.push(sym.name); else names.set(sym.path, [sym.name]);
  }
  const index = Object.keys(snap.tree)
    .filter((p) => snap.tree[p].kind === "file")
    .map((p) => new FileInfo(p, names.get(p) ?? [], snap.docs?.[p]));
  indexCache.set(snap, index);
  return index;
}

/**
 * Necessary condition for any word match: every match (exact, or prefix in either direction on words ≥ 4 chars)
 * shares its first four characters with the token, and those appear in the file's blob.
 */
export function mayMatch(f: FileInfo, tokens: string[]): boolean {
  return tokens.some((t) => f.blob.includes(t.length < 4 ? t : t.slice(0, 4)));
}

/** Rare words weigh more: weight ∈ [0.3, 1] from how many files mention the token. */
export function idfWeights(index: FileInfo[], tokens: string[]): Weights {
  const n = index.length || 1;
  const w: Weights = new Map();
  for (const t of tokens) {
    const key = t.length < 4 ? t : t.slice(0, 4);
    let df = 0;
    for (const f of index) if (f.blob.includes(key) && f.words.has(t)) df++;
    w.set(t, 0.3 + 0.7 * Math.min(1, Math.log(1 + n / (1 + df)) / Math.log(1 + n)));
  }
  return w;
}

const weightOf = (w: Weights, t: string) => w.get(t) ?? 1;

/** How well one symbol name answers the query: weighted coverage × name precision, bonuses for full/exact matches. */
export function symbolScore(name: string, tokens: string[], w: Weights): number {
  const words = wordsOf(name);
  if (!words.length || !tokens.length) return 0;
  const total = tokens.reduce((s, t) => s + weightOf(w, t), 0);
  let hit = 0, matched = 0;
  for (const t of tokens) {
    const m = matchWord(t, words);
    if (m) { hit += m * weightOf(w, t); matched++; }
  }
  if (!matched) return 0;
  const cov = hit / total;
  const shortWords = wordsOf(name.split(".").pop() || name); // judge precision on the member's own name: its class only adds coverage
  let s = SYM_COVER * cov * (0.5 + 0.5 * Math.min(1, matched / Math.max(1, shortWords.length)));
  if (cov >= 0.999 && tokens.length >= 2) s += SYM_FULL;
  // order-invariant: "parse user" and "user parse" name the same symbol
  if (tokens.length >= 2 && shortWords.length === tokens.length && tokens.every((t) => shortWords.includes(t))) s += SYM_EXACT;
  return s;
}


/** Query relevance of a file (no priors). Seeds and recent focus count as relevance. */
export function relevance(f: FileInfo, tokens: string[], w: Weights, isSeed: boolean, isRecent: boolean): number {
  let s = (isSeed ? 120 : 0) + (isRecent ? 40 : 0);
  if (!tokens.length) return s + 2 * f.names.length;
  const total = tokens.reduce((x, t) => x + weightOf(w, t), 0);
  const all = [...f.words];
  let covered = 0;
  for (const t of tokens) {
    const m = matchWord(t, f.pathWords);
    s += PATH_WORD * m * weightOf(w, t);
    if (f.stemWords.includes(t)) s += STEM_WORD * weightOf(w, t);
    const inDoc = +f.docWords.has(t);
    s += (DOC_WORD * inDoc) * weightOf(w, t);
    covered += Math.max(m, matchWord(t, all), DOC_COVER * inDoc) * weightOf(w, t);
  }
  const joined = tokens.join("");
  if (joined.length >= 4 && f.pathWords.join("").includes(joined)) s += PHRASE;
  const cm = compoundMatch(f, tokens, w);
  s += cm.bonus;
  for (const t of cm.covered) covered += matchWord(t, all) < 1 ? weightOf(w, t) : 0;
  const best = f.names.map((n) => symbolScore(n, tokens, w)).sort((a, b) => b - a);
  s += (best[0] ?? 0) + 0.25 * (best[1] ?? 0);
  if (tokens.length >= 2) s += FILE_COVER * (covered / total);
  return s;
}
