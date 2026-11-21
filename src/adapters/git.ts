/** Lightweight git delta. Zero deps. Uses the `git` CLI if present (no shell involved). */

import { execFileSync } from "child_process";
import { existsSync } from "fs";
import { join } from "path";

export type GitDelta = {
  available: boolean;
  head?: string;
  changed: string[]; // relative paths
  message?: string;
};

/** Raw stdout (untrimmed: porcelain output starts with a significant space). */
function run(args: string[], cwd: string): string {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch {
    return "";
  }
}

/** Parse `git status --porcelain -z`: entries are "XY path", renames carry an extra old path. */
export function parsePorcelainZ(out: string): string[] {
  const parts = out.split("\0");
  const paths: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    paths.push(entry.slice(3));
    if (entry[0] === "R" || entry[0] === "C") i++; // skip the original path
  }
  return paths;
}

export function gitDelta(root: string = process.cwd()): GitDelta {
  if (!existsSync(join(root, ".git"))) {
    return { available: false, changed: [], message: "not a git repo" };
  }
  const head = run(["rev-parse", "--short", "HEAD"], root).trim();
  if (!head) return { available: false, changed: [], message: "git not available" };

  // staged + unstaged + untracked files (each untracked file listed individually)
  const changed = parsePorcelainZ(run(["status", "--porcelain", "-z", "-uall"], root));
  return { available: true, head, changed, message: changed.length ? `${changed.length} dirty` : "clean" };
}

/**
 * Files git considers part of the project: tracked + untracked, minus everything .gitignore excludes.
 * null when `root` is not inside a usable git work tree (callers then fall back to a plain walk).
 */
export function gitFileSet(root: string): Set<string> | null {
  try {
    const out = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], {
      cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024,
    });
    return new Set(out.split("\0").filter(Boolean));
  } catch {
    return null;
  }
}

/** A commit touching more files than this is an import, rename sweep or shallow-clone root: no recency signal. */
const BULK_COMMIT_FILES = 30;

/** Recently changed files, newest first. Bulk commits are skipped: marking every file "recent" ranks nothing. */
export function gitLogPaths(root: string, n = 20): string[] {
  if (!existsSync(join(root, ".git"))) return [];
  const out = run(["log", "--name-only", "--pretty=format:%x00", "-n", String(n)], root);
  const set = new Set<string>();
  for (const commit of out.split("\0")) {
    const files = commit.split("\n").map((l) => l.trim()).filter(Boolean);
    if (files.length > BULK_COMMIT_FILES) continue;
    for (const p of files) if (!p.startsWith(".")) set.add(p);
  }
  return [...set];
}
