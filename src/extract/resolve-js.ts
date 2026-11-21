/** JS/TS import resolution against a snapshot. Bare package names never resolve to local files. */

import type { Snapshot } from "../core/types.ts";

function joinRel(dir: string, rel: string): string {
  const parts = (dir ? dir.split("/") : []).concat(rel.split("/"));
  const out: string[] = [];
  for (const p of parts) {
    if (p === "" || p === ".") continue;
    if (p === "..") out.pop();
    else out.push(p);
  }
  return out.join("/");
}

export function resolveJsImport(snap: Snapshot, from: string, imp: string): string | null {
  const dir = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
  const base = joinRel(imp.startsWith(".") ? dir : "", imp);
  const candidates = [
    base,
    base + ".ts",
    base + ".tsx",
    base + ".js",
    base.replace(/\.js$/, ".ts"), // TS ESM style: import "./x.js" → x.ts
    base + "/index.ts",
    base + "/index.js",
  ];
  for (const c of candidates) {
    if (snap.tree[c]?.kind === "file") return c;
  }
  return null;
}
