/** Safety fuzz: `bun bench/fuzz/run.ts [iterations] [seed]`. Exit 1 on any contract violation. Also prints how often a structurally accepted edit still has more syntax errors than before (TypeScript oracle) — the hole `--verify` exists for. */

import { clearWrites } from "./trace.ts";
import { rmSync } from "fs";
import { buildCorpus } from "./corpus.ts";
import { rng } from "./rng.ts";
import { hasOracle } from "./oracle.ts";
import { fuzzEdit, fuzzInsert, fuzzDelete, fuzzReplace } from "./edits.ts";
import { fuzzRename, fuzzBatch, fuzzHook } from "./multi.ts";
import { restore, snap } from "./ctx.ts";
import type { Ctx, Report } from "./ctx.ts";

export async function fuzz(iters: number, seed: number, srcRoot = process.cwd()): Promise<Report> {
  const { root, files } = await buildCorpus(srcRoot);
  const rep: Report = { iters, seed, violations: [], byOp: {}, invalid: {}, oracle: hasOracle, samples: [] };
  const c: Ctx = { root, files, orig: new Map(), dirty: new Set(), r: rng(seed), rep };
  c.orig = snap(c);
  clearWrites();
  try {
    for (let i = 0; i < iters; i++) {
      const x = c.r.next();
      if (x < 0.35) fuzzEdit(c); else if (x < 0.5) fuzzInsert(c); else if (x < 0.6) fuzzDelete(c); else if (x < 0.72) fuzzReplace(c);
      else if (x < 0.85) fuzzRename(c, i); else if (x < 0.95) fuzzBatch(c); else fuzzHook(c);
      restore(c);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
  return rep;
}

export function summary(r: Report): string {
  const ops = Object.entries(r.byOp).map(([k, v]) => `${k}: ${v.accepted} accepted, ${v.rejected} rejected`).join("\n  ");
  const inv = Object.entries(r.invalid).sort().map(([k, v]) => `${k.padEnd(20)} ${String(v.accepted).padStart(5)} accepted, ${String(v.invalid).padStart(4)} with new syntax errors`).join("\n  ");
  return [`fuzz seed=${r.seed} iterations=${r.iters}`, `  ${ops}`, `violations: ${r.violations.length}`, ...r.violations.slice(0, 10).map((v) => `  ${v}`),
    ...(process.env.FUZZ_SAMPLES ? r.samples : []),
    r.oracle ? `accepted TypeScript edits that made the syntax worse (no --verify):\n  ${inv}` : "(TypeScript not found: syntax-hole measurement skipped)"].join("\n");
}

if (import.meta.main) {
  const rep = await fuzz(Number(process.argv[2] ?? process.env.TOME_FUZZ_OPS ?? 100), Number(process.argv[3] ?? 1));
  console.log(summary(rep));
  process.exit(rep.violations.length ? 1 : 0);
}
