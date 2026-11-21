/** Format and write unified Tome + competitor results. */

import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { RESULTS_DIR } from "./paths.ts";
import type { RepoMetrics } from "./tome-runner.ts";
import type { PeerResult } from "./peers.ts";

export type BenchRow = {
  targetId: string;
  targetName: string;
  tier: string;
  metrics: RepoMetrics;
  peers: PeerResult[];
};

export function ensureResultsDir() {
  mkdirSync(RESULTS_DIR, { recursive: true });
}

function orientTok(m: RepoMetrics): number | undefined {
  return m.queries.find((q) => q.id === "orient")?.usedTokens;
}

function qTok(m: RepoMetrics, id: string): number | undefined {
  return m.queries.find((q) => q.id === id)?.usedTokens;
}

function peerTok(peers: PeerResult[], tool: string): string {
  const p = peers.find((x) => x.tool === tool);
  if (!p) return "—";
  if (p.status === "skipped") return "skip";
  if (p.status === "error") return "err";
  return p.tokens != null ? String(p.tokens) : "—";
}

function pct(part?: number, whole?: number): string {
  if (part == null || whole == null || whole <= 0) return "—";
  const v = (1 - part / whole) * 100;
  if (!Number.isFinite(v)) return "—";
  return `${v.toFixed(1)}%`;
}

export function summarize(rows: BenchRow[]): string {
  const lines: string[] = [];
  lines.push("# Tome vs competitors — benchmark results");
  lines.push("");
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push("");
  lines.push("## Size of tools (install footprint)");
  lines.push("");
  lines.push("| Tool | Approx size | Deps |");
  lines.push("|------|-------------|------|");
  lines.push("| **Tome** | ~54–65 KB source / zip | **0** |");
  lines.push("| raw_dump (baseline) | n/a (script) | 0 |");
  lines.push("| Repomix | ~672 KB npm package | ~28 |");
  lines.push("| mcp-codebase-index | small Python | 0 runtime |");
  lines.push("| T-Zero | Python package | Python ecosystem |");
  lines.push("| codebase-memory-mcp | **~48–50 MB binary** | 0 after install |");
  lines.push("");
  lines.push("## Summary — tokens (lower is better for context cost)");
  lines.push("");
  lines.push(
    "| Tier | Target | Files | Tome orient | Tome auth | Tome entry | Tome deps | raw_dump | Repomix | T-Zero skel | Savings vs dump |"
  );
  lines.push(
    "|------|--------|------:|------------:|----------:|-----------:|----------:|---------:|--------:|------------:|-----------------:|"
  );

  for (const row of rows) {
    const m = row.metrics;
    const dump = row.peers.find((p) => p.tool === "raw_dump" && p.status === "ok")?.tokens;
    const orient = orientTok(m);
    lines.push(
      `| ${row.tier} | ${row.targetName} | ${m.files ?? "—"} | ${orient ?? "—"} | ${qTok(m, "auth") ?? "—"} | ${qTok(m, "entry") ?? "—"} | ${qTok(m, "deps") ?? "—"} | ${peerTok(row.peers, "raw_dump")} | ${peerTok(row.peers, "repomix")} | ${peerTok(row.peers, "tzero")} | ${pct(orient, dump)} |`
    );
  }

  lines.push("");
  lines.push("## Savings detail");
  lines.push("");
  lines.push(
    "Savings vs dump = `1 - (tome_orient / raw_dump)`. Repomix column is an alternate dump if it ran successfully."
  );
  lines.push("");

  for (const row of rows) {
    const m = row.metrics;
    const dump = row.peers.find((p) => p.tool === "raw_dump")?.tokens;
    const orient = orientTok(m);
    lines.push(`### ${row.targetName} (\`${row.targetId}\`, tier ${row.tier})`);
    lines.push("");
    lines.push(`- Root: \`${m.root}\``);
    lines.push(`- Init: ${m.initOk ? "ok" : "FAIL"} in ${m.initMs} ms · files=${m.files} symbols=${m.symbols}`);
    lines.push(`- Position (recurring): \`${m.position || "—"}\``);
    if (orient != null && dump) {
      lines.push(
        `- **Orient savings vs raw_dump: ${pct(orient, dump)}** (${orient} / ${dump} tokens)`
      );
    }
    lines.push("");
    lines.push("#### Tome queries");
    lines.push("");
    lines.push("| Query | Kind | Budget | Used | ms | Focus (top) |");
    lines.push("|-------|------|-------:|-----:|---:|-------------|");
    for (const q of m.queries) {
      const focus = (q.focus || []).slice(0, 3).join(", ") || "—";
      lines.push(
        `| ${q.id} | ${q.kind} | ${q.budget} | ${q.usedTokens ?? "err"} | ${q.ms} | ${focus} |`
      );
    }
    lines.push("");
    lines.push("#### Peers");
    lines.push("");
    lines.push("| Tool | Status | Tokens | ms | Note |");
    lines.push("|------|--------|-------:|---:|------|");
    for (const p of row.peers) {
      lines.push(
        `| ${p.tool} | ${p.status} | ${p.tokens ?? "—"} | ${p.ms} | ${(p.note || p.error || "").replace(/\|/g, "/")} |`
      );
    }
    lines.push("");
  }

  lines.push("## How to read");
  lines.push("");
  lines.push("- **Tome orient/auth/entry/deps**: budgeted cascade/focus materializations (what the model sees for that intent).");
  lines.push("- **raw_dump**: every source-ish file concatenated (chars/4). Fair “send the repo” baseline.");
  lines.push("- **Repomix**: industry packer dump (when installable).");
  lines.push("- **T-Zero**: AST skeleton tokens (when installed) — comparable to a structural outline, not full bodies.");
  lines.push("- **mcp-codebase-index / CBM**: index/graph tools; token columns often need MCP client logs.");
  lines.push("- **Position**: cost of the *next* turn after focus (~tens of tokens).");
  lines.push("");

  return lines.join("\n");
}

export function writeResults(rows: BenchRow[], stamp?: string): { json: string; md: string } {
  ensureResultsDir();
  const s = stamp || new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const jsonPath = join(RESULTS_DIR, `bench-${s}.json`);
  const mdPath = join(RESULTS_DIR, `bench-${s}.md`);
  writeFileSync(jsonPath, JSON.stringify({ stamp: s, rows }, null, 2));
  writeFileSync(mdPath, summarize(rows));
  return { json: jsonPath, md: mdPath };
}
