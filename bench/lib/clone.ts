/** Clone or resolve benchmark targets into bench/work/<id>. */

import { existsSync, mkdirSync, rmSync, readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { spawnSync } from "child_process";
import { WORK_DIR, targetDir, TOME_ROOT, TARGETS_PATH } from "./paths.ts";

export type Target = {
  id: string;
  name: string;
  kind: "local" | "git";
  path?: string;
  url?: string;
  ref?: string;
  shallow?: boolean;
  subdir?: string;
  note?: string;
};

export function ensureWorkDir() {
  mkdirSync(WORK_DIR, { recursive: true });
}

function countTrackedFiles(dir: string): number {
  let n = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop()!;
    let ents: string[];
    try {
      ents = readdirSync(d);
    } catch {
      continue;
    }
    for (const name of ents) {
      if (name === ".git" || name === ".tome" || name === "node_modules") continue;
      const p = join(d, name);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) stack.push(p);
      else if (st.isFile()) n++;
    }
  }
  return n;
}

function gitClone(url: string, dest: string, ref?: string, shallow = true): void {
  const args = ["clone"];
  if (shallow) args.push("--depth", "1");
  if (ref) args.push("--branch", ref);
  args.push(url, dest);
  console.error(`$ git ${args.join(" ")}`);
  const r = spawnSync("git", args, {
    stdio: "inherit",
    env: { ...process.env, GIT_LFS_SKIP_SMUDGE: "1" },
  });
  if (r.status !== 0) {
    throw new Error(
      `git clone failed for ${url}\nManual: git clone ${shallow ? "--depth 1 " : ""}${ref ? `--branch ${ref} ` : ""}${url} ${dest}`
    );
  }
}

/** Ensure working tree has real files (not an interrupted clone). */
function ensureCheckout(dest: string, url: string, ref?: string): void {
  const files = countTrackedFiles(dest);
  if (files >= 5) return;
  console.error(`  incomplete checkout (${files} files) — repairing…`);
  // try hard reset / checkout
  let r = spawnSync("git", ["-C", dest, "checkout", "-f", "HEAD"], { encoding: "utf8" });
  if (countTrackedFiles(dest) >= 5) return;
  r = spawnSync("git", ["-C", dest, "reset", "--hard", "HEAD"], { encoding: "utf8" });
  if (countTrackedFiles(dest) >= 5) return;
  // last resort: delete and reclone once
  console.error(`  re-cloning ${url}`);
  rmSync(dest, { recursive: true, force: true });
  gitClone(url, dest, ref, true);
  if (countTrackedFiles(dest) < 5) {
    throw new Error(
      `Clone of ${url} has almost no files (${countTrackedFiles(dest)}). Network interrupted — re-run with --force on a stable connection.`
    );
  }
}

export function prepareTarget(t: Target, force = false): string {
  ensureWorkDir();
  const dest = targetDir(t.id);

  if (t.kind === "local") {
    const src =
      !t.path || t.path === "."
        ? TOME_ROOT
        : t.path.startsWith("/")
          ? t.path
          : join(TOME_ROOT, t.path);
    if (!existsSync(src)) throw new Error(`Local path missing: ${src}`);
    return src;
  }

  if (t.kind === "git") {
    if (!t.url) throw new Error(`Target ${t.id} missing url`);
    if (force && existsSync(dest)) rmSync(dest, { recursive: true, force: true });
    if (!existsSync(dest)) {
      gitClone(t.url, dest, t.ref, t.shallow !== false);
    }
    ensureCheckout(dest, t.url, t.ref);
    if (t.subdir) {
      const sub = join(dest, t.subdir);
      if (!existsSync(sub)) throw new Error(`subdir ${t.subdir} not found in ${t.id}`);
      return sub;
    }
    return dest;
  }

  throw new Error(`Unknown kind for ${t.id}`);
}

export function loadTargets(): {
  queries: Array<{
    id: string;
    label: string;
    purpose: string;
    kind: "focus" | "cascade";
    budget: number;
  }>;
  tiers: Record<string, Target[]>;
  competitors: Array<{ id: string; name: string; install: string; notes: string }>;
} {
  return JSON.parse(readFileSync(TARGETS_PATH, "utf8"));
}
