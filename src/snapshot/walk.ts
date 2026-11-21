/** Zero-dep recursive walker. Ignores common noise, and in a git work tree, everything .gitignore excludes. */

import { readdirSync, lstatSync, readFileSync, type Dirent } from "fs";
import { join, extname } from "path";
import { gitFileSet } from "../adapters/git.ts";
import { CODE_EXTENSIONS } from "../extract/lang.ts";

const IGNORE = new Set([
  "node_modules", ".git", ".tome", "dist", "build", "coverage",
  ".next", ".nuxt", ".cache", "vendor", "__pycache__", ".venv",
  "target", "bin", "obj", "venv", "site-packages",
]);

// Listed files: every supported language, plus docs/config that give structure but no symbols.
const CODE_EXT = new Set([...CODE_EXTENSIONS, ".json", ".md", ".css", ".html", ".vue", ".svelte"]);

export type WalkEntry = {
  abs: string;
  rel: string;
  size: number;
  mtime: number;
  ctime: number;
  isDir: boolean;
};

/** Real projects nest deeper than a toy limit would allow; lstat (no symlink following) already prevents loops. */
export const MAX_DEPTH = 64;

export function walk(root: string, maxDepth = MAX_DEPTH): WalkEntry[] {
  const out: WalkEntry[] = [];
  const listed = gitFileSet(root); // null outside a git work tree
  const listedDirs = new Set<string>();
  for (const f of listed ?? []) for (let i = f.indexOf("/"); i > 0; i = f.indexOf("/", i + 1)) listedDirs.add(f.slice(0, i));

  /** Build `rel` from the recursion prefix: path.relative() per entry is the hot path on large trees. */
  function rec(dir: string, prefix: string, depth: number) {
    if (depth > maxDepth) return;
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const name = ent.name;
      if (IGNORE.has(name) || name.startsWith(".")) continue;
      const rel = prefix ? `${prefix}/${name}` : name;
      if (listed && (ent.isDirectory() ? !listedDirs.has(rel) : !listed.has(rel))) continue; // ignored by git
      if (ent.isSymbolicLink()) continue; // never follow symlinks (avoids loops and escaping the root)
      const abs = join(dir, name);
      let st;
      try {
        st = lstatSync(abs);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        out.push({ abs, rel, size: 0, mtime: st.mtimeMs, ctime: st.ctimeMs, isDir: true });
        rec(abs, rel, depth + 1);
      } else if (st.isFile() && CODE_EXT.has(extname(name).toLowerCase())) {
        out.push({ abs, rel, size: st.size, mtime: st.mtimeMs, ctime: st.ctimeMs, isDir: false });
      }
    }
  }

  rec(root, "", 0);
  return out;
}

/** null when the file cannot be read right now (vanished, permissions): callers skip it and retry next time. */
export function tryReadText(abs: string): string | null {
  try {
    return readFileSync(abs, "utf8");
  } catch {
    return null;
  }
}

export function readText(abs: string): string {
  try {
    return readFileSync(abs, "utf8");
  } catch {
    return "";
  }
}
