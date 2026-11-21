/** Who is affected by a change: files that import the changed files (and use the changed names), and the tests that cover them. */

import { join } from "path";
import { resolveImport } from "./imports.ts";
import { tryReadText } from "../snapshot/walk.ts";
import type { Snapshot } from "./types.ts";

export type Impact = { path: string; uses: string[]; of: string };
export type ChangedNames = { path: string; oldPath?: string; names: string[] };

const MAX_READS = 40; // importer files read per diff
const TEST_RE = /(^|\/)(tests?|__tests__|specs?)\/|[._-](test|spec)\.[a-z]+$|(^|\/)test_[^/]*$|_test\.[a-z]+$/i;
const reverseCache = new WeakMap<Snapshot, Map<string, string[]>>();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** target path → files that import it (resolved through each file's own language). Cached per snapshot. */
export function importersMap(snap: Snapshot): Map<string, string[]> {
  const hit = reverseCache.get(snap);
  if (hit) return hit;
  const m = new Map<string, string[]>();
  for (const [from, specs] of Object.entries(snap.imports)) {
    const targets = new Set<string>();
    for (const spec of specs) {
      const to = resolveImport(snap, from, spec);
      if (to && to !== from) targets.add(to);
    }
    for (const to of targets) m.set(to, [...(m.get(to) ?? []), from]);
  }
  for (const list of m.values()) list.sort();
  reverseCache.set(snap, m);
  return m;
}

/** Importers of the changed files that are not themselves changed; `uses` lists the changed names they mention. */
export function impactOf(root: string, snap: Snapshot, changed: ChangedNames[], skip: ReadonlySet<string>, max = 12): Impact[] {
  const rev = importersMap(snap);
  const text = new Map<string, string>();
  const out = new Map<string, Impact>();
  for (const c of changed) {
    for (const target of [c.path, c.oldPath].filter((x): x is string => !!x)) {
      for (const imp of rev.get(target) ?? []) {
        if (skip.has(imp)) continue;
        const entry = out.get(imp) ?? { path: imp, uses: [], of: target };
        out.set(imp, entry);
        if (!c.names.length) continue;
        if (!text.has(imp) && text.size < MAX_READS) text.set(imp, tryReadText(join(root, imp)) ?? "");
        const body = text.get(imp) ?? "";
        for (const n of c.names) if (!entry.uses.includes(n) && new RegExp(`(?<![\\w$])${esc(n)}(?![\\w$])`).test(body)) entry.uses.push(n);
      }
    }
  }
  return [...out.values()].sort((a, b) => b.uses.length - a.uses.length || a.path.localeCompare(b.path)).slice(0, max);
}

const stemOf = (p: string) => (p.split("/").pop() ?? "").replace(/\.[^.]+$/, "").replace(/^test_/, "").replace(/[._-](test|spec)$/, "").toLowerCase();

/** Tests that import a changed file, then tests named after one. */
export function testsFor(snap: Snapshot, changed: string[], skip: ReadonlySet<string>, limit = 8): string[] {
  const rev = importersMap(snap);
  const direct = new Set<string>();
  for (const c of changed) for (const i of rev.get(c) ?? []) if (TEST_RE.test(i) && !skip.has(i)) direct.add(i);
  const stems = changed.map(stemOf).filter((s) => s.length >= 3);
  const named = Object.keys(snap.tree)
    .filter((p) => snap.tree[p].kind === "file" && TEST_RE.test(p) && !direct.has(p) && !skip.has(p))
    .filter((p) => stems.some((s) => (p.split("/").pop() ?? "").toLowerCase().includes(s)))
    .sort();
  return [...[...direct].sort(), ...named].slice(0, limit);
}
