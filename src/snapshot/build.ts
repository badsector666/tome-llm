/** Build a Snapshot from the working tree, reusing whatever is unchanged in a previous one. */

import { readdirSync } from "fs";
import { join } from "path";
import { walk, tryReadText } from "./walk.ts";
import { extractSymbolsFor, extractImportsFor, isCode } from "../extract/lang.ts";
import { fileSummary } from "../extract/docs.ts";
import { hashString, hashFile } from "./hash.ts";
import { wireChildren, symbolsByPath } from "./tree.ts";
import type { Snapshot, TreeNode, SymbolLoc } from "../core/types.ts";

/** Only code files have symbols and import edges; prose that says "class members" is not a class. */

/** Larger "source" files are generated, minified or binary: listed for structure, never read. */
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const looksBinary = (text: string) => text.slice(0, 8000).includes("\0");

const MAX_PROJ = 32;
/** Parse .csproj/Package.swift once per build; the mapping lives in the snapshot so queries never read files. */
function projectModules(root: string, tree: Record<string, TreeNode>): { modules: Record<string, string>; files: string[] } {
  const out: Record<string, string> = {}, dirs = new Set<string>([""]);
  for (const p of Object.keys(tree)) if (p.endsWith(".cs")) for (let d = p.slice(0, p.lastIndexOf("/")); d; d = d.slice(0, d.lastIndexOf("/"))) dirs.add(d);
  const cs: [string, string][] = [];
  for (const d of [...dirs].sort()) { try { for (const e of readdirSync(join(root, d), { withFileTypes: true })) if (e.isFile() && e.name.endsWith(".csproj")) cs.push([d, e.name]); } catch {} if (cs.length >= MAX_PROJ) break; }
  for (const [d, name] of cs.slice(0, MAX_PROJ)) {
    const text = tryReadText(join(root, d, name))?.slice(0, 65536) ?? "";
    for (const m of text.matchAll(/<(RootNamespace|AssemblyName)>([^<]+)<\/\1>/g)) { const k = "cs:" + m[2].trim().toLowerCase(); if (k.length > 3 && !out[k]) out[k] = d; }
  }
  const sw = tryReadText(join(root, "Package.swift"))?.slice(0, 65536) ?? "";
  for (const m of sw.matchAll(/\.target\s*\(\s*name:\s*"([^"]+)"([\s\S]{0,200}?)\)/g)) { const p = /path:\s*"([^"]+)"/.exec(m[2])?.[1] ?? `Sources/${m[1]}`; out["swift:" + m[1].toLowerCase()] = p.replace(/^\.\//, ""); }
  return { modules: out, files: [...cs.map(([d, n]) => [d, n].filter(Boolean).join("/")), ...(sw ? ["Package.swift"] : [])] };
}

/** Bump when extraction output changes so stale snapshots are rebuilt. */
export const SNAPSHOT_SCHEMA = 11; // 11: project-file import mappings; 10: 16 more languages; 9: C#/Swift import edges; 8: per-file doc summaries (docs); 7: native extractors for Go/Rust/Java/PHP/C/C++/C#/Kotlin/Swift/Ruby (5: + ctime in the fast-path key (4: size cap, binary skip, .gitignore-aware)

export function isCurrent(snap: Snapshot | null | undefined): snap is Snapshot {
  return !!snap && snap.schema === SNAPSHOT_SCHEMA;
}

export async function buildSnapshot(
  root: string,
  prev?: Snapshot
): Promise<{ snap: Snapshot; changed: string[] }> {
  const old = isCurrent(prev) ? prev : undefined;
  const oldSyms = symbolsByPath(old);
  const tree: Record<string, TreeNode> = {}; const symbols: Record<string, SymbolLoc> = {};
  const imports: Record<string, string[]> = {}; const docs: Record<string, string> = {};
  const fileHashes: string[] = []; const changed: string[] = []; const seen = new Set<string>(); let bytes = 0;

  const carry = (rel: string) => {
    for (const [key, sym] of oldSyms.get(rel) ?? []) symbols[key] = sym;
    imports[rel] = old?.imports[rel] ?? [];
    if (old?.docs?.[rel]) docs[rel] = old.docs[rel];
  };

  for (const e of walk(root)) {
    seen.add(e.rel);
    const before = old?.tree[e.rel];
    if (e.isDir) {
      tree[e.rel] = { path: e.rel, kind: "dir", hash: "", size: 0, mtime: e.mtime, children: [] };
      if (!before) changed.push(e.rel);
      continue;
    }
    bytes += e.size;
    // fast path: same size + mtime ⇒ same content, so skip reading the file
    if (before?.kind === "file" && before.mtime === e.mtime && before.ctime === e.ctime && before.size === e.size) {  // ctime: a same-size rewrite with a restored mtime still changes it
      tree[e.rel] = { ...before };
      fileHashes.push(before.hash);
      carry(e.rel);
      continue;
    }
    if (e.size > MAX_SOURCE_BYTES) {
      const hash = await hashString(`large:${e.size}:${e.mtime}`);
      fileHashes.push(hash);
      tree[e.rel] = { path: e.rel, kind: "file", hash, size: e.size, mtime: e.mtime, ctime: e.ctime };
      imports[e.rel] = [];
      if (before?.hash !== hash) changed.push(e.rel);
      continue;
    }
    const content = tryReadText(e.abs);
    if (content === null) { bytes -= e.size; continue; } // vanished or unreadable: leave it out so the next update retries
    const hash = await hashFile(content);
    fileHashes.push(hash);
    tree[e.rel] = { path: e.rel, kind: "file", hash, size: e.size, mtime: e.mtime, ctime: e.ctime };
    if (before?.kind === "file" && before.hash === hash) {
      carry(e.rel);
      continue;
    }
    changed.push(e.rel);
    if (!isCode(e.rel) || looksBinary(content)) { imports[e.rel] = []; continue; }
    const syms = extractSymbolsFor(e.rel, content);
    for (const s of syms) symbols[`${e.rel}:${s.name}`] = s;
    imports[e.rel] = extractImportsFor(e.rel, content);
    const doc = fileSummary(e.rel, content, syms);
    if (doc) docs[e.rel] = doc;
  }

  for (const [p, node] of Object.entries(old?.tree ?? {})) {
    if (node.kind === "file" && !seen.has(p)) changed.push(`${p} (deleted)`);
  }
  const proj = projectModules(root, tree);
  if (old && JSON.stringify(proj.modules) !== JSON.stringify(old.projectModules ?? {})) changed.push(...proj.files);
  wireChildren(tree);

  const snap: Snapshot = {
    root, created: Date.now(), hash: await hashString(fileHashes.sort().join("|")), schema: SNAPSHOT_SCHEMA,
    tree, symbols, imports, docs, projectModules: proj.modules,
    stats: { files: fileHashes.length, symbols: Object.keys(symbols).length, bytes },
  };
  return { snap, changed };
}
