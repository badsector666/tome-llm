/**
 * Competitor / baseline runners.
 * Each returns a PeerResult so the report can align columns.
 * Tools that are not installed are marked status:"skipped" with a reason —
 * the suite still completes and prints what it could measure.
 */

import { spawnSync, execSync } from "child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "fs";
import { join, relative } from "path";
import { RESULTS_DIR } from "./paths.ts";

export type PeerStatus = "ok" | "skipped" | "error";

export type PeerResult = {
  tool: string;
  status: PeerStatus;
  ms: number;
  /** Primary token metric (orient / pack / skeleton). */
  tokens?: number;
  /** Optional extra metrics. */
  extra?: Record<string, number | string | boolean>;
  error?: string;
  note?: string;
};

const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "build", "coverage", ".next", ".tome",
  "vendor", "__pycache__", ".venv", "venv", "target", ".turbo", ".cache",
]);
const CODE_EXT = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".rs", ".java",
  ".kt", ".c", ".h", ".cpp", ".hpp", ".cs", ".rb", ".php", ".swift", ".md",
  ".json", ".yml", ".yaml", ".toml",
]);

function walkFiles(root: string, maxFiles = 50_000): string[] {
  const out: string[] = [];
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop()!;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (name.startsWith(".") && name !== ".env.example") continue;
      if (SKIP_DIRS.has(name)) continue;
      const p = join(dir, name);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) stack.push(p);
      else if (st.isFile()) {
        const dot = name.lastIndexOf(".");
        const ext = dot >= 0 ? name.slice(dot).toLowerCase() : "";
        if (CODE_EXT.has(ext) || ext === "") {
          out.push(p);
          if (out.length >= maxFiles) return out;
        }
      }
    }
  }
  return out;
}

/** Rough token estimate: chars / 4 (same heuristic many tools use). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Baseline: concatenate source-ish files and estimate tokens. */
export function runRawDump(root: string): PeerResult {
  const t0 = performance.now();
  try {
    const files = walkFiles(root);
    let chars = 0;
    let used = 0;
    for (const f of files) {
      try {
        const s = readFileSync(f, "utf8");
        chars += s.length;
        used++;
      } catch {
        /* binary or unreadable */
      }
    }
    const tokens = Math.ceil(chars / 4);
    return {
      tool: "raw_dump",
      status: "ok",
      ms: Math.round(performance.now() - t0),
      tokens,
      extra: { files: used, chars },
      note: "All source-ish files concatenated; tokens ≈ chars/4. Dump baseline.",
    };
  } catch (e: any) {
    return {
      tool: "raw_dump",
      status: "error",
      ms: Math.round(performance.now() - t0),
      error: String(e?.message || e),
    };
  }
}

function which(cmd: string): string | null {
  try {
    const r = spawnSync("which", [cmd], { encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  } catch {}
  return null;
}

function runCmd(
  cmd: string,
  args: string[],
  cwd: string,
  timeoutMs = 180_000
): { status: number; stdout: string; stderr: string; ms: number } {
  const t0 = performance.now();
  const r = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    timeout: timeoutMs,
    env: { ...process.env, NO_COLOR: "1", CI: "1" },
    maxBuffer: 32 * 1024 * 1024,
  });
  return {
    status: r.status ?? 1,
    stdout: r.stdout || "",
    stderr: r.stderr || "",
    ms: Math.round(performance.now() - t0),
  };
}

/** Repomix one-shot pack token count. */
export function runRepomix(root: string): PeerResult {
  const t0 = performance.now();
  const npm = which("npx") || which("npm");
  if (!npm) {
    return {
      tool: "repomix",
      status: "skipped",
      ms: 0,
      note: "npx/npm not found. Install Node and: npm i -g repomix",
    };
  }

  // Prefer npx --yes repomix
  const outFile = join(root, ".tome-bench-repomix-out.txt");
  const r = runCmd(
    "npx",
    ["--yes", "repomix@latest", "--output", outFile, "--style", "plain"],
    root,
    300_000
  );

  if (r.status !== 0) {
    // Fallback: our own dump is already raw_dump; mark error
    return {
      tool: "repomix",
      status: "error",
      ms: r.ms,
      error: (r.stderr || r.stdout || "repomix failed").slice(0, 300),
      note: "Use raw_dump as dump baseline if Repomix cannot run.",
    };
  }

  try {
    const text = existsSync(outFile) ? readFileSync(outFile, "utf8") : r.stdout;
    // Repomix often prints "Total Tokens: N"
    const m =
      text.match(/Total Tokens?:\s*([\d,]+)/i) ||
      (r.stdout + r.stderr).match(/Total Tokens?:\s*([\d,]+)/i);
    const tokens = m
      ? parseInt(m[1].replace(/,/g, ""), 10)
      : estimateTokens(text);
    return {
      tool: "repomix",
      status: "ok",
      ms: r.ms,
      tokens,
      extra: { outBytes: text.length },
      note: "One-shot packed dump (plain).",
    };
  } catch (e: any) {
    return {
      tool: "repomix",
      status: "error",
      ms: Math.round(performance.now() - t0),
      error: String(e?.message || e),
    };
  }
}

/** mcp-codebase-index — structural orient via CLI if installed. */
export function runMcpCodebaseIndex(root: string): PeerResult {
  const t0 = performance.now();
  const bin = which("mcp-codebase-index") || which("codebase-index");
  if (!bin) {
    // try python -m
    const py = which("python3") || which("python");
    if (!py) {
      return {
        tool: "mcp-codebase-index",
        status: "skipped",
        ms: 0,
        note: 'Not installed. pip install "mcp-codebase-index[mcp]"',
      };
    }
    // Probe import
    const probe = runCmd(py, ["-c", "import mcp_codebase_index.project_indexer"], root, 15_000);
    if (probe.status !== 0) {
      return {
        tool: "mcp-codebase-index",
        status: "skipped",
        ms: probe.ms,
        note: 'Package not installed. pip install "mcp-codebase-index[mcp]"',
      };
    }
  }

  // The package is an MCP server, not an `index` CLI. Build the index through its
  // programmatic API so the measured work matches Tome's `init`.
  const script = `
import sys, time
from mcp_codebase_index.project_indexer import ProjectIndexer
t = time.perf_counter()
idx = ProjectIndexer(sys.argv[1]).index()
print(f"FILES={len(idx.files) if hasattr(idx, 'files') else 0} MS={round((time.perf_counter()-t)*1000)}")
`;
  const tmp = join(RESULTS_DIR, "_mci_probe.py");
  try { mkdirSync(RESULTS_DIR, { recursive: true }); writeFileSync(tmp, script); } catch {}
  const idx = runCmd(py || "python3", [tmp, root], root, 300_000);
  const m = (idx.stdout || "").match(/FILES=(\d+)\s+MS=(\d+)/);
  if (!m) {
    return {
      tool: "mcp-codebase-index",
      status: "error",
      ms: idx.ms,
      error: (idx.stderr || idx.stdout || "index failed").slice(0, 300),
      note: "Programmatic index build failed; check the installed fork.",
    };
  }
  return {
    tool: "mcp-codebase-index",
    status: "ok",
    ms: parseInt(m[2], 10),
    tokens: undefined,
    extra: { indexed: true, files: parseInt(m[1], 10) },
    note: "Index built via programmatic API. Queries are interactive MCP — token columns need client logs.",
  };
}

/** T-Zero skeleton size if installed. */
export function runTZero(root: string): PeerResult {
  const t0 = performance.now();
  const py = which("python3") || which("python");
  if (!py) {
    return {
      tool: "tzero",
      status: "skipped",
      ms: 0,
      note: "python not found. pip install tzero-mcp",
    };
  }
  const probe = runCmd(
    py,
    ["-c", "import tzero.tzero_v3; print('ok')"],
    root,
    15_000
  );
  if (probe.status !== 0) {
    return {
      tool: "tzero",
      status: "skipped",
      ms: probe.ms,
      note: "Not installed. See https://github.com/toprakahmetaydogmus/TZeroAlgorithm",
    };
  }

  // Generate ultra skeleton for the tree if API allows; otherwise mark ok with note
  const script = `
import sys, os
from pathlib import Path
root = Path(sys.argv[1])
try:
    from tzero.tzero_v3 import TokenReducer, count_tokens_precise
except Exception as e:
    print("ERR", e)
    sys.exit(2)
total_raw = 0
total_red = 0
n = 0
for p in root.rglob("*"):
    if not p.is_file():
        continue
    if any(x in p.parts for x in ("node_modules",".git","dist","__pycache__",".tome")):
        continue
    if p.suffix.lower() not in {".py",".ts",".tsx",".js",".jsx",".go",".rs"}:
        continue
    try:
        s = p.read_text(encoding="utf-8", errors="ignore")
    except Exception:
        continue
    total_raw += count_tokens_precise(s)
    try:
        r = TokenReducer.reduce(s, str(p), mode="ultra")
        total_red += count_tokens_precise(r)
    except Exception:
        total_red += count_tokens_precise(s[:200])
    n += 1
    if n > 5000:
        break
print(f"FILES={n} RAW={total_raw} RED={total_red}")
`;
  const tmp = join(RESULTS_DIR, "_tzero_probe.py");
  try {
    mkdirSync(RESULTS_DIR, { recursive: true });
    writeFileSync(tmp, script);
  } catch {}
  const r = runCmd(py, [tmp, root], root, 300_000);
  const m = (r.stdout || "").match(/FILES=(\d+)\s+RAW=(\d+)\s+RED=(\d+)/);
  if (!m) {
    return {
      tool: "tzero",
      status: "error",
      ms: r.ms,
      error: (r.stderr || r.stdout || "tzero probe failed").slice(0, 300),
    };
  }
  return {
    tool: "tzero",
    status: "ok",
    ms: r.ms,
    tokens: parseInt(m[3], 10),
    extra: {
      files: parseInt(m[1], 10),
      rawTokens: parseInt(m[2], 10),
      reducedTokens: parseInt(m[3], 10),
    },
    note: "AST ultra skeleton tokens across scanned source files.",
  };
}

/** codebase-memory-mcp — only if binary present; structural, not dump. */
export function runCodebaseMemoryMcp(root: string): PeerResult {
  const bin = which("codebase-memory-mcp");
  if (!bin) {
    return {
      tool: "codebase-memory-mcp",
      status: "skipped",
      ms: 0,
      note:
        "Binary not on PATH (~50MB). Install: curl -fsSL https://raw.githubusercontent.com/DeusData/codebase-memory-mcp/main/install.sh | bash",
    };
  }
  const t0 = performance.now();
  const r = runCmd(bin, ["--version"], root, 15_000);
  // Full index is heavy; record presence + version only unless INDEX=1
  if (process.env.CBM_INDEX === "1") {
    const idx = runCmd(bin, ["index", root], root, 600_000);
    return {
      tool: "codebase-memory-mcp",
      status: idx.status === 0 ? "ok" : "error",
      ms: idx.ms,
      error: idx.status === 0 ? undefined : (idx.stderr || idx.stdout).slice(0, 300),
      note: "Indexed. Token savings are on structural MCP queries, not full dump.",
      extra: { version: (r.stdout || "").trim() },
    };
  }
  return {
    tool: "codebase-memory-mcp",
    status: "ok",
    ms: Math.round(performance.now() - t0),
    extra: { version: (r.stdout || "").trim(), indexed: false },
    note: "Binary present. Set CBM_INDEX=1 to run full index (slow on large trees).",
  };
}

export type PeerSuite = PeerResult[];

export function runAllPeers(root: string, opts?: { skipRepomix?: boolean }): PeerSuite {
  const out: PeerResult[] = [];
  out.push(runRawDump(root));
  if (!opts?.skipRepomix) out.push(runRepomix(root));
  else
    out.push({
      tool: "repomix",
      status: "skipped",
      ms: 0,
      note: "Skipped via --skip-repomix",
    });
  out.push(runMcpCodebaseIndex(root));
  out.push(runTZero(root));
  out.push(runCodebaseMemoryMcp(root));
  return out;
}
