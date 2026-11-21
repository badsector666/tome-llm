/** Run Tome against a prepared repo root and collect metrics. */

import { spawnSync } from "child_process";
import { existsSync, rmSync } from "fs";
import { join } from "path";
import { TOME_ROOT } from "./paths.ts";

const CLI = join(TOME_ROOT, "src", "cli", "main.ts");

export type QuerySpec = {
  id: string;
  label: string;
  purpose: string;
  kind: "focus" | "cascade";
  budget: number;
};

export type QueryResult = {
  id: string;
  label: string;
  kind: string;
  budget: number;
  ok: boolean;
  ms: number;
  usedTokens?: number;
  focus?: string[];
  phases?: Array<{ id: string; tok: number; kept: number }>;
  position?: string;
  error?: string;
  stdoutPreview?: string;
};

export type RepoMetrics = {
  root: string;
  initMs: number;
  initOk: boolean;
  files?: number;
  symbols?: number;
  hash?: string;
  position?: string;
  queries: QueryResult[];
};

function runBun(args: string[], cwd: string, timeoutMs = 120_000): {
  status: number;
  stdout: string;
  stderr: string;
  ms: number;
} {
  const t0 = performance.now();
  const r = spawnSync("bun", args, {
    cwd,
    encoding: "utf8",
    timeout: timeoutMs,
    env: { ...process.env, NO_COLOR: "1" },
  });
  return {
    status: r.status ?? 1,
    stdout: r.stdout || "",
    stderr: r.stderr || "",
    ms: Math.round(performance.now() - t0),
  };
}

/** Wipe any previous .tome so init is cold. */
export function coldInit(root: string): {
  ok: boolean;
  ms: number;
  files?: number;
  symbols?: number;
  hash?: string;
  error?: string;
} {
  const tomeDir = join(root, ".tome");
  if (existsSync(tomeDir)) rmSync(tomeDir, { recursive: true, force: true });

  const r = runBun([CLI, "init"], root);
  if (r.status !== 0) {
    return { ok: false, ms: r.ms, error: r.stderr || r.stdout || "init failed" };
  }
  try {
    const j = JSON.parse(r.stdout);
    return {
      ok: !!j.ok,
      ms: r.ms,
      files: j.files,
      symbols: j.symbols,
      hash: j.hash,
    };
  } catch {
    return { ok: true, ms: r.ms };
  }
}

export function runPosition(root: string): string {
  const r = runBun([CLI, "position"], root, 30_000);
  return (r.stdout || "").trim();
}

export function runQuery(root: string, q: QuerySpec): QueryResult {
  const args =
    q.kind === "cascade"
      ? [CLI, "cascade", q.purpose, "--budget", String(q.budget), "--json"]
      : [CLI, "focus", q.purpose, "--budget", String(q.budget), "--json"];

  const r = runBun(args, root);
  const base: QueryResult = {
    id: q.id,
    label: q.label,
    kind: q.kind,
    budget: q.budget,
    ok: r.status === 0,
    ms: r.ms,
  };

  if (r.status !== 0) {
    return { ...base, error: (r.stderr || r.stdout || "failed").slice(0, 400) };
  }

  try {
    const j = JSON.parse(r.stdout);
    if (q.kind === "cascade") {
      return {
        ...base,
        usedTokens: j.usedTokens,
        focus: j.focus,
        phases: j.phases?.map((p: any) => ({
          id: p.id,
          tok: p.tok,
          kept: Array.isArray(p.kept) ? p.kept.length : p.kept,
        })),
        stdoutPreview: (j.context || "").slice(0, 200),
      };
    }
    return {
      ...base,
      usedTokens: j.usedTokens,
      focus: j.position?.focus || j.focus,
      position: j.position ? JSON.stringify(j.position).slice(0, 120) : undefined,
      stdoutPreview: (j.context || "").slice(0, 200),
    };
  } catch {
    // non-json fallback: parse "# used N tokens" from stderr
    const m = (r.stderr || "").match(/used[= ](\d+)/i);
    return {
      ...base,
      usedTokens: m ? parseInt(m[1], 10) : undefined,
      stdoutPreview: (r.stdout || "").slice(0, 200),
    };
  }
}

export function measureRepo(root: string, queries: QuerySpec[]): RepoMetrics {
  const init = coldInit(root);
  const position = init.ok ? runPosition(root) : undefined;
  const results: QueryResult[] = [];
  if (init.ok) {
    for (const q of queries) results.push(runQuery(root, q));
  }
  return {
    root,
    initMs: init.ms,
    initOk: init.ok,
    files: init.files,
    symbols: init.symbols,
    hash: init.hash,
    position,
    queries: results,
  };
}
