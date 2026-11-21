/** Python imports (extraction) and their resolution to files in the snapshot. */

import type { Snapshot } from "../core/types.ts";
import { maskPython } from "./py-mask.ts";

const MAX_NAMES = 24;
const MAX_SPECS = 60;

/** Logical lines of masked code, continuation lines joined: "from a import (\n b,\n c)" → one line. */
function statements(content: string): string[] {
  const { masked, logical } = maskPython(content);
  const out: string[] = [];
  masked.forEach((line, i) => {
    if (logical[i]) out.push(line.trim());
    else if (out.length) out[out.length - 1] += " " + line.trim();
  });
  return out;
}

const names = (list: string) =>
  list.replace(/[()]/g, " ").split(",").map((n) => n.trim().split(/\s+as\s+/)[0].trim()).filter((n) => /^[A-Za-z_]\w*$/.test(n)).slice(0, MAX_NAMES);

/** "import a.b as c, d" → a.b, d. "from .x import y, z" → .x, .x.y, .x.z (a name may itself be a submodule). */
export function extractPyImports(content: string): string[] {
  const set = new Set<string>();
  for (const stmt of statements(content)) {
    for (const part of stmt.split(";")) {
      const s = part.trim();
      let m: RegExpExecArray | null;
      if ((m = /^import\s+(.+)$/.exec(s))) {
        for (const item of m[1].split(",")) {
          const mod = item.trim().split(/\s+as\s+/)[0].trim();
          if (/^[\w.]+$/.test(mod)) set.add(mod);
        }
      } else if ((m = /^from\s+(\.*)([\w.]*)\s+import\s+(.+)$/.exec(s))) {
        const base = m[1] + m[2];
        if (base === "__future__" || (!base && !m[1])) continue;
        if (m[2] || m[1]) set.add(base);
        for (const n of names(m[3])) set.add(base.endsWith(".") ? base + n : `${base}.${n}`);
      }
    }
    if (set.size >= MAX_SPECS) break;
  }
  return [...set].slice(0, MAX_SPECS);
}

const parent = (dir: string) => (dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "");

/** Relative imports count dots from the importing file; absolute ones are tried from each ancestor directory (src/ layouts, nested roots). */
export function resolvePyImport(snap: Snapshot, from: string, spec: string): string | null {
  const exists = (p: string) => snap.tree[p]?.kind === "file";
  const dots = /^\.*/.exec(spec)![0].length;
  const rest = spec.slice(dots).replace(/\./g, "/");
  const at = (base: string): string | null => {
    const stem = [base, rest].filter(Boolean).join("/");
    if (!stem) return null;
    return (rest ? [`${stem}.py`, `${stem}/__init__.py`] : [`${stem}/__init__.py`]).find(exists) ?? null;
  };
  let dir = parent(from);
  if (dots) {
    for (let k = 1; k < dots; k++) dir = parent(dir);
    return at(dir);
  }
  for (let d = dir; ; d = parent(d)) {
    const hit = at(d);
    if (hit) return hit;
    if (!d) break;
  }
  return at("src") ?? at("lib");
}
