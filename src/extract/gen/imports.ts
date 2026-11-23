/** Import edges: per-language extractors (regex over statement starts) and resolvers over the snapshot file list (no file reads). */

import type { Snapshot } from "../../core/types.ts";

type Index = { byBase: Map<string, string[]>; dirs: Map<string, string[]> };
const indexes = new WeakMap<object, Index>();
const MAX_SPECS = 400;

function indexOf(snap: Snapshot): Index {
  let ix = indexes.get(snap.tree);
  if (ix) return ix;
  ix = { byBase: new Map(), dirs: new Map() };
  for (const [p, n] of Object.entries(snap.tree)) {
    if (n.kind !== "file") continue;
    const cut = p.lastIndexOf("/"), base = p.slice(cut + 1), dir = cut < 0 ? "" : p.slice(0, cut);
    ix.byBase.set(base, [...(ix.byBase.get(base) ?? []), p]);
    ix.dirs.set(dir, [...(ix.dirs.get(dir) ?? []), p]);
  }
  indexes.set(snap.tree, ix);
  return ix;
}
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ""), common = (a: string, b: string) => { let k = 0; while (k < a.length && a[k] === b[k]) k++; return k; }, norm = (p: string) => { const out: string[] = []; for (const s of p.split("/")) { if (s === "..") out.pop(); else if (s && s !== ".") out.push(s); } return out.join("/"); };

/** File whose path ends with `rel` (+ one of exts); relative to `from`'s directory first, then anywhere (src/, lib/, include/ layouts), nearest to `from` winning. */
function find(snap: Snapshot, from: string, rel: string, exts: string[], relative = true): string | null {
  const ix = indexOf(snap);
  for (const ext of exts) {
    const target = rel.endsWith(ext) ? rel : rel + ext;
    if (relative) { const here = norm(`${dirOf(from)}/${target}`); if (snap.tree[here]?.kind === "file") return here; }
    const cands = (ix.byBase.get(target.slice(target.lastIndexOf("/") + 1)) ?? []).filter((p) => p === target || p.endsWith("/" + target) && p !== from);
    if (cands.length) return cands.sort((a, b) => common(b, from) - common(a, from) || a.length - b.length)[0];
  }
  return null;
}

type Lang = { extract: (src: string) => string[]; resolve: (snap: Snapshot, from: string, spec: string) => string | null };
const lines = (src: string, re: RegExp, pick: (m: RegExpExecArray) => string | undefined = (m) => m[1]): string[] => {
  const out = new Set<string>();
  for (const l of src.split("\n")) { const m = re.exec(l); const v = m && pick(m); if (v) out.add(v); if (out.size >= MAX_SPECS) break; }
  return [...out];
};

const dotted = (exts: string[]) => (snap: Snapshot, from: string, spec: string) => { const parts = spec.split("."); for (let n = parts.length; n >= 2; n--) { const hit = find(snap, from, parts.slice(0, n).join("/"), exts, false); if (hit) return hit; } return null; };
const path = (exts: string[]) => (snap: Snapshot, from: string, spec: string) => find(snap, from, spec.replace(/^\.\//, ""), exts);
const ns = (sep: RegExp, exts: string[]) => (snap: Snapshot, from: string, spec: string) => { const parts = spec.split(sep); for (let n = 0; n < parts.length; n++) { const hit = find(snap, from, parts.slice(n).join("/"), exts, false); if (hit) return hit; } return null; };
function goDir(snap: Snapshot, from: string, spec: string): string | null {
  const ix = indexOf(snap), parts = spec.split("/");
  for (let n = 0; n < parts.length - (parts.length > 1 ? 0 : 1); n++) {
    const dir = parts.slice(n).join("/");
    const files = (ix.dirs.get(dir) ?? []).filter((p) => p.endsWith(".go") && !p.endsWith("_test.go") && p !== from).sort();
    if (files.length && (parts.length > 1 || n === 0)) return files.find((p) => p.endsWith(`/${dir.split("/").pop()}.go`)) ?? files[0];
  }
  return null;
}
function rust(snap: Snapshot, from: string, spec: string): string | null {
  const [kind, rest] = [spec.slice(0, 3), spec.slice(4)];
  const dir = from.endsWith("/mod.rs") || /\/(?:lib|main)\.rs$/.test(from) || !from.includes("/") ? dirOf(from) : from.replace(/\.rs$/, "");
  const file = (stem: string) => [`${stem}.rs`, `${stem}/mod.rs`].find((p) => snap.tree[p]?.kind === "file") ?? null;
  if (kind === "mod") return file(norm(`${dir}/${rest}`));
  const segs = rest.split("::");
  let base = dir;
  if (segs[0] === "crate") { let d = dirOf(from); while (d && !["lib.rs", "main.rs"].some((r) => snap.tree[`${d}/${r}`])) d = dirOf(d); base = d; segs.shift(); }
  else if (segs[0] === "super") { while (segs[0] === "super") { base = dirOf(base); segs.shift(); } }
  else if (segs[0] === "self") segs.shift();
  for (let n = segs.length; n >= 1; n--) { const hit = file(norm(`${base}/${segs.slice(0, n).join("/")}`)); if (hit) return hit; }
  return null;
}

const JVM = (exts: string[]): Lang => ({ extract: (s) => lines(s, /^\s*import\s+(?:static\s+)?([\w.]+)(?:\s+as\s+\w+)?\s*;?\s*$/), resolve: dotted(exts) }), INCLUDE: Lang = { extract: (s) => lines(s, /^\s*#\s*(?:include|import)\s+"([^"]+)"/), resolve: path([""]) };

/** Namespace/module → file: the first segment must name a directory; a single segment is external. */
function moduleResolve(exts: string[], key: string): Lang["resolve"] {
  return (snap, from, spec) => {
    const parts = spec.toLowerCase().split(/[.:]/).filter(Boolean);
    if (!parts.length) return null; const [root, leaf] = [parts[0], parts[parts.length - 1]];
    const dir = snap.projectModules?.[key + root]?.toLowerCase().replace(/\/$/, "");
    if (dir !== undefined) {
      const pre = dir ? dir + "/" : "";
      let hit: string | null = null;
      for (const p of Object.keys(snap.tree)) {
        const lp = p.toLowerCase();
        if (p === from || snap.tree[p]?.kind !== "file" || !exts.some((e) => lp.endsWith(e)) || !lp.startsWith(pre)) continue;
        if (parts.length > 1 && !lp.slice(pre.length).replace(/\.[^./]+$/, "").split("/").includes(leaf)) continue;
        if (!hit || common(p, from) > common(hit, from) || (common(p, from) === common(hit, from) && p.length < hit.length)) hit = p;
      }
      if (hit) return hit;
    }
    if (parts.length < 2) return null;
    let best: string | null = null, bestScore = 0;
    for (const p of Object.keys(snap.tree)) {
      if (p === from || snap.tree[p]?.kind !== "file" || !exts.some((e) => p.endsWith(e))) continue;
      const segs = p.toLowerCase().replace(/\.[^./]+$/, "").split("/");
      if (!segs.includes(root)) continue;
      const score = 1 + (segs.includes(leaf) ? 2 : parts.length > 2 && segs.some((s) => parts.includes(s)) ? 1 : 0);
      if (score > bestScore || (score === bestScore && best && common(p, from) > common(best, from))) { bestScore = score; best = p; }
    }
    return best;
  };
}
const CSHARP: Lang = { extract: (s) => lines(s, /^\s*(?:global\s+)?using\s+(?:static\s+)?([\w.]+)\s*(?:=\s*([\w.]+))?\s*;?\s*$/, (m) => m[2] ?? m[1]), resolve: moduleResolve([".cs"], "cs:") }, SWIFT: Lang = { extract: (s) => lines(s, /^\s*import\s+(?:(?:typealias|struct|class|enum|protocol|let|var)\s+)?([\w.]+)/), resolve: moduleResolve([".swift"], "swift:") };

export const IMPORTS: Record<string, Lang> = {
  java: JVM([".java"]), kotlin: JVM([".kt", ".java"]),
  csharp: CSHARP, swift: SWIFT,
  c: INCLUDE,
  go: { extract: (s) => { const out = new Set<string>(); let block = false; for (const l of s.split("\n")) { if (/^\s*import\s*\(/.test(l)) block = true; else if (block && /^\s*\)/.test(l)) block = false; const m = block ? /^\s*(?:[\w.]+\s+)?"([^"]+)"/.exec(l) : /^\s*import\s+(?:[\w.]+\s+)?"([^"]+)"/.exec(l); if (m) out.add(m[1]); } return [...out]; }, resolve: goDir },
  rust: { extract: (s) => [...lines(s, /^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;/, (m) => `mod:${m[1]}`), ...lines(s, /^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+((?:crate|super|self)(?:::\w+)+)/, (m) => `use:${m[1]}`)], resolve: rust },
  ruby: { extract: (s) => lines(s, /^\s*require(?:_relative)?\s*\(?\s*['"]([^'"]+)['"]/, (m) => (/require_relative/.test(m[0]) ? "./" : "") + m[1]), resolve: (snap, from, spec) => (spec.startsWith("./") ? find(snap, from, spec.slice(2), [".rb"]) : find(snap, from, spec, [".rb"], false)) },
  php: { extract: (s) => [...lines(s, /^\s*use\s+([\w\\]+)(?:\s+as\s+\w+)?\s*;/, (m) => m[1]), ...lines(s, /(?:require|include)(?:_once)?\s*\(?\s*(?:__DIR__\s*\.\s*)?['"]\/?([^'"]+\.php)['"]/)], resolve: (snap, from, spec) => (spec.endsWith(".php") ? find(snap, from, spec, [".php"]) : ns(/\\/, [".php"])(snap, from, spec)) },
};
