/** Shared state for a fuzz run: the project, original contents, counters and violations. */

import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { writes, clearWrites } from "./trace.ts";
import { extractSymbolsFor } from "../../src/extract/lang.ts";
import type { Rng } from "./rng.ts";

export type Report = {
  iters: number; seed: number; violations: string[];
  byOp: Record<string, { accepted: number; rejected: number }>;
  invalid: Record<string, { accepted: number; invalid: number }>; // oracle: accepted edits whose result has more syntax errors than before
  oracle: boolean; samples: string[];
};
export type Ctx = { root: string; files: string[]; orig: Map<string, string>; dirty: Set<string>; r: Rng; rep: Report };

export const read = (c: Ctx, p: string) => readFileSync(join(c.root, p), "utf8");
export const snap = (c: Ctx, paths: string[] = c.files) => new Map(paths.map((p) => [p, read(c, p)]));
export const changed = (c: Ctx, before: Map<string, string>) => {
  const diff = [...before.keys()].filter((p) => read(c, p) !== before.get(p));
  for (const p of c.files) if (writes.has(join(c.root, p))) c.dirty.add(p);
  return diff;
};
export const restore = (c: Ctx) => {
  for (const p of c.dirty) writeFileSync(join(c.root, p), c.orig.get(p)!);
  c.dirty.clear();
  clearWrites();
};
export const bad = (c: Ctx, op: string, msg: string) => c.rep.violations.push(`[${op}] ${msg}`);
export const count = (c: Ctx, op: string, ok: boolean) => { const o = (c.rep.byOp[op] ??= { accepted: 0, rejected: 0 }); ok ? o.accepted++ : o.rejected++; };

/** A random function/method/class symbol in a random file (retries a few files). */
export function pickSymbol(c: Ctx) {
  for (let i = 0; i < 12; i++) {
    const path = c.r.pick(c.files), text = c.orig.get(path)!;
    const syms = extractSymbolsFor(path, text).filter((s) => ["fn", "method", "class"].includes(s.kind));
    if (syms.length) return { path, text, sym: c.r.pick(syms) };
  }
  return null;
}
