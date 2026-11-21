/** Find or rewrite whole-word uses of a name in one file. Code only by default: comments, strings and templates are skipped (and counted). Masks keep columns, so positions carry over to the raw text. */

import { maskedLinesFor } from "../extract/lang.ts";
import { shadowRanges } from "./shadow.ts";

export const IDENT = /^[A-Za-z_$][\w$]*$/;
export const memberName = (name: string) => name.slice(name.lastIndexOf(".") + 1);
export const wordRe = (name: string) => new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$")}(?![\\w$])`, "g");

export type FileScan = { lines: number[]; count: number; skipped: number; skippedLines: number[]; shadowed: number };

/** Per line: positions of code matches (from the mask, minus lines inside a scope that redefines the name) and the number of raw matches. */
function hits(path: string, text: string, name: string, all: boolean): { raw: string[]; code: number[][]; all: number[]; shadowed: number } {
  const raw = text.split("\n");
  const masked = maskedLinesFor(path, text);
  const re = wordRe(name);
  const code = raw.map((l, i) => [...(masked?.[i] ?? l).matchAll(re)].map((m) => m.index!));
  let shadowed = 0;
  if (!all) for (const [a, b] of shadowRanges(path, text, masked ?? raw, name)) for (let i = a - 1; i < b; i++) { shadowed += code[i].length; code[i] = []; }
  return { raw, code, all: raw.map((l) => [...l.matchAll(re)].length), shadowed };
}

export function scanFile(path: string, text: string, name: string, all = false): FileScan {
  const h = hits(path, text, name, all);
  const lines: number[] = [], skippedLines: number[] = [];
  let count = 0, skipped = 0;
  h.raw.forEach((_, i) => {
    const c = all ? h.all[i] : h.code[i].length;
    if (c) { lines.push(i + 1); count += c; }
    const s = all ? 0 : h.all[i] - h.code[i].length;
    if (s > 0) { skipped += s; skippedLines.push(i + 1); }
  });
  return { lines, count, skipped: skipped - h.shadowed, skippedLines, shadowed: h.shadowed };
}

export function rewriteFile(path: string, text: string, name: string, to: string, all = false): string {
  if (all) return text.replace(wordRe(name), to);
  const h = hits(path, text, name, all);
  return h.raw.map((l, i) => h.code[i].reduceRight((s, at) => s.slice(0, at) + to + s.slice(at + name.length), l)).join("\n");
}
