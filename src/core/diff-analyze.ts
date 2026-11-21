/** Turn a git diff into per-file facts: which symbols were touched, what was removed. Symbols are re-extracted from the working tree, never trusted from a (possibly stale) snapshot. */

import { join } from "path";
import { gitShow } from "../adapters/git-diff.ts";
import type { GitDiff } from "../adapters/git-diff.ts";
import { extractSymbolsFor, isCode } from "../extract/lang.ts";
import { tryReadText } from "../snapshot/walk.ts";
import { touchedSymbols } from "./diff-symbols.ts";
import type { Touched } from "./diff-symbols.ts";

export type ChangedFile = { path: string; oldPath?: string; status: string; added: number; removed: number; touched: Touched[]; topLevel: number; removedNames: string[] };

export function analyze(root: string, gd: GitDiff): ChangedFile[] {
  const out: ChangedFile[] = [];
  for (const f of gd.files) {
    const c: ChangedFile = { path: f.path, oldPath: f.oldPath, status: f.status, added: f.added, removed: f.removed, touched: [], topLevel: 0, removedNames: [] };
    if (isCode(f.path) && !f.binary) {
      if (f.status === "D") {
        const old = gitShow(root, gd.rev, f.path);
        c.removedNames = old ? extractSymbolsFor(f.path, old).map((s) => s.name).slice(0, 12) : [];
      } else {
        const text = tryReadText(join(root, f.path));
        if (text !== null) {
          const syms = extractSymbolsFor(f.path, text);
          if (f.untracked) { c.added = text.split("\n").length; c.touched = syms.map((s) => ({ ...s, changed: s.end - s.start + 1 })); }
          else Object.assign(c, touchedSymbols(syms, f.hunks, text.split("\n").length));
        }
      }
    }
    out.push(c);
  }
  return out.sort((a, b) => b.added + b.removed - (a.added + a.removed) || a.path.localeCompare(b.path));
}
