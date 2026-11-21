/** Working-tree changes vs a base, as per-file hunks in new-file line numbers. git CLI only, no shell. */

import { execFileSync } from "child_process";

export type DiffFile = {
  path: string;
  oldPath?: string; // renames
  status: "M" | "A" | "D" | "R";
  hunks: [number, number][]; // inclusive new-side line ranges; a pure deletion touches the line it was cut from
  added: number;
  removed: number;
  binary?: boolean;
  untracked?: boolean;
};
export type GitDiff = { available: boolean; base: string; rev: string; files: DiffFile[]; message?: string }; // base: label; rev: the revision actually diffed against

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"; // diff target for a repo with no commits yet

function git(root: string, args: string[]): string | null {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 512 * 1024 * 1024 });
  } catch {
    return null;
  }
}

/** git quotes only control characters, quotes and backslashes when core.quotepath=off. */
const unquote = (p: string) =>
  p.startsWith('"') && p.endsWith('"') ? p.slice(1, -1).replace(/\\(["\\tn])/g, (_, c) => ({ '"': '"', "\\": "\\", t: "\t", n: "\n" })[c as string]!) : p;

/** Parse `git diff --unified=0 --no-prefix -M` output. Exported for tests. */
export function parseUnifiedZero(out: string): DiffFile[] {
  const files: DiffFile[] = [];
  let cur: DiffFile | null = null;
  for (const line of out.split("\n")) {
    if (line.startsWith("diff --git ")) { cur = { path: "", status: "M", hunks: [], added: 0, removed: 0 }; files.push(cur); continue; }
    if (!cur) continue;
    let m: RegExpExecArray | null;
    if (line.startsWith("rename from ")) { cur.oldPath = unquote(line.slice(12)); cur.status = "R"; }
    else if (line.startsWith("rename to ")) cur.path = unquote(line.slice(10));
    else if (line.startsWith("new file mode")) cur.status = "A";
    else if (line.startsWith("deleted file mode")) cur.status = "D";
    else if ((m = /^Binary files (.+) and (.+) differ$/.exec(line))) { cur.binary = true; cur.path ||= unquote(m[2] === "/dev/null" ? m[1] : m[2]); }
    else if (line.startsWith("--- ")) { if (line !== "--- /dev/null") cur.path ||= unquote(line.slice(4).replace(/\t$/, "")); } // git adds a TAB after paths containing spaces
    else if (line.startsWith("+++ ")) { if (line !== "+++ /dev/null") cur.path = unquote(line.slice(4).replace(/\t$/, "")); }
    else if ((m = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line))) {
      const start = Number(m[2]);
      const count = m[3] === undefined ? 1 : Number(m[3]);
      cur.removed += m[1] === undefined ? 1 : Number(m[1]);
      cur.added += count;
      cur.hunks.push(count === 0 ? [Math.max(1, start), start + 1] : [start, start + count - 1]);
    }
  }
  return files.filter((f) => f.path);
}

const ownIndex = (p: string) => p === ".tome" || p.startsWith(".tome/"); // Tome's own files are never part of a project's change

/** `ref` compares against the merge-base with HEAD (branch review); without it, against HEAD. Includes staged, unstaged and untracked work. */
export function gitDiff(root: string, ref?: string): GitDiff {
  if (git(root, ["rev-parse", "--is-inside-work-tree"]) === null) return { available: false, base: "", rev: "", files: [], message: "not a git work tree" };
  let base = git(root, ["rev-parse", "--verify", "-q", "HEAD"]) !== null ? "HEAD" : EMPTY_TREE;
  if (ref) {
    if (git(root, ["rev-parse", "--verify", "-q", ref]) === null) return { available: false, base: ref, rev: "", files: [], message: `unknown ref: ${ref}` };
    base = git(root, ["merge-base", ref, "HEAD"])?.trim() || ref;
  }
  const out = git(root, ["-c", "core.quotepath=off", "diff", "--unified=0", "--no-color", "--no-ext-diff", "--no-prefix", "-M", base]) ?? "";
  const files = parseUnifiedZero(out).filter((f) => !ownIndex(f.path));
  const seen = new Set(files.map((f) => f.path));
  for (const p of (git(root, ["ls-files", "-o", "--exclude-standard", "-z"]) ?? "").split("\0").filter(Boolean)) {
    if (!seen.has(p) && !ownIndex(p)) files.push({ path: p, status: "A", hunks: [[1, Number.MAX_SAFE_INTEGER]], added: 0, removed: 0, untracked: true });
  }
  return { available: true, base: ref ?? (base === "HEAD" ? "HEAD" : "empty"), rev: base, files };
}

/** File content at revision `rev` (to list what a deleted or renamed file used to define). */
export function gitShow(root: string, rev: string, path: string): string | null {
  return git(root, ["show", `${rev}:${path}`]);
}
