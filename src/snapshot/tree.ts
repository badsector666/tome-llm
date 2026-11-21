/** Tree helpers for snapshot building. */

import type { Snapshot, TreeNode, SymbolLoc } from "../core/types.ts";

export function wireChildren(tree: Record<string, TreeNode>): void {
  const kids = new Map<string, string[]>();
  for (const p of Object.keys(tree)) {
    const i = p.lastIndexOf("/");
    const parent = i < 0 ? "" : p.slice(0, i);
    const list = kids.get(parent) ?? [];
    list.push(p);
    kids.set(parent, list);
  }
  for (const p of Object.keys(tree)) {
    if (tree[p].kind === "dir") tree[p].children = kids.get(p) ?? [];
  }
}

export function symbolsByPath(snap?: Snapshot): Map<string, [string, SymbolLoc][]> {
  const out = new Map<string, [string, SymbolLoc][]>();
  for (const [key, sym] of Object.entries(snap?.symbols ?? {})) {
    const list = out.get(sym.path) ?? [];
    list.push([key, sym]);
    out.set(sym.path, list);
  }
  return out;
}
