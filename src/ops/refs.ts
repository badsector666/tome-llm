/** Every use of a name across the indexed files: zero model tokens, capped output. Code only unless `all`. Definitions are listed first. */

import { readFileSync } from "fs";
import { join } from "path";
import { loadSnapshot } from "../snapshot/store.ts";
import { extractSymbolsFor } from "../extract/lang.ts";
import { IDENT, scanFile } from "./scan-file.ts";
export { IDENT, memberName } from "./scan-file.ts";

export type FileRefs = { path: string; lines: number[]; count: number; skipped: number; skippedLines: number[]; shadowed: number; defs: number[] };
const MAX_BYTES = 1_000_000;

/** Files that use `name` as a whole word, with 1-based line numbers and where it is defined. null = no snapshot or not an identifier. */
export function scanRefs(root: string, name: string, all = false): FileRefs[] | null {
  const snap = loadSnapshot(root);
  if (!snap || !IDENT.test(name)) return null;
  const out: FileRefs[] = [];
  for (const [path, node] of Object.entries(snap.tree)) {
    if (node.kind !== "file") continue;
    let text: string;
    try { text = readFileSync(join(root, path), "utf8"); } catch { continue; }
    if (text.length > MAX_BYTES || text.includes("\0") || !text.includes(name)) continue;
    const r = scanFile(path, text, name, all);
    if (!r.count && !r.skipped && !r.shadowed) continue;
    const defs = extractSymbolsFor(path, text).filter((s) => s.name.slice(s.name.lastIndexOf(".") + 1) === name).map((s) => s.start);
    out.push({ path, ...r, defs });
  }
  return out.sort((a, b) => Number(!!b.defs.length) - Number(!!a.defs.length) || b.count - a.count || a.path.localeCompare(b.path));
}

export function formatRefs(name: string, files: FileRefs[], max = 25): string {
  const used = files.filter((f) => f.count);
  const total = used.reduce((n, f) => n + f.count, 0), skipped = files.reduce((n, f) => n + f.skipped, 0), local = files.reduce((n, f) => n + f.shadowed, 0);
  const defs = files.flatMap((f) => f.defs.map((d) => `${f.path}:${d}`));
  const rows = used.slice(0, max).map((f) => `${f.path}: ${f.lines.slice(0, 12).join(",")}${f.lines.length > 12 ? ",…" : ""} (${f.count})`);
  return [
    `${name}: ${total} uses in ${used.length} files${skipped ? `; ${skipped} more in strings/comments/templates` : ""}${local ? `; ${local} in functions that redefine ${name} locally` : ""}${skipped || local ? " (--all to include)" : ""}`,
    ...(defs.length ? [`defined: ${defs.slice(0, 4).join(" ")}`] : []),
    ...rows, ...(used.length > max ? [`… ${used.length - max} more files`] : []),
  ].join("\n");
}
