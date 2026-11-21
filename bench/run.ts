#!/usr/bin/env bun
/**
 * Unified Tome + competitor benchmark
 *
 * Usage:
 *   bun bench/run.ts                     # all tiers S+A+B (default full)
 *   bun bench/run.ts --tier S            # only S
 *   bun bench/run.ts --tier A            # S+A
 *   bun bench/run.ts --tier B            # S+A+B
 *   bun bench/run.ts --only express
 *   bun bench/run.ts --force             # re-clone
 *   bun bench/run.ts --skip-clone
 *   bun bench/run.ts --skip-repomix      # faster; still has raw_dump baseline
 *   bun bench/run.ts --tome-only         # skip all peers
 *   bun bench/run.ts --list
 */

import { loadTargets, prepareTarget, type Target } from "./lib/clone.ts";
import { measureRepo } from "./lib/tome-runner.ts";
import { runAllPeers, type PeerResult } from "./lib/peers.ts";
import { writeResults, type BenchRow } from "./lib/report.ts";
import { existsSync } from "fs";
import { targetDir } from "./lib/paths.ts";

function arg(flag: string): boolean {
  return process.argv.includes(flag);
}
function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const cfg = loadTargets();
  const force = arg("--force");
  const skipClone = arg("--skip-clone");
  const skipRepomix = arg("--skip-repomix");
  const tomeOnly = arg("--tome-only");
  const only = argValue("--only");
  // Default: full suite (all tiers) so one command fills everything
  const tierArg = (argValue("--tier") || "B").toUpperCase();

  if (arg("--list")) {
    console.log("Tiers and targets:\n");
    for (const [tier, list] of Object.entries(cfg.tiers)) {
      console.log(`  ${tier}:`);
      for (const t of list) console.log(`    ${t.id.padEnd(16)} ${t.name}  (${t.note || ""})`);
    }
    console.log("\nQueries:");
    for (const q of cfg.queries)
      console.log(`  ${q.id.padEnd(10)} [${q.kind}] budget=${q.budget}  ${q.label}`);
    console.log("\nPeers (auto when installed, else skipped with reason):");
    console.log("  raw_dump, repomix, mcp-codebase-index, tzero, codebase-memory-mcp");
    console.log("\nCompetitors install hints:");
    for (const c of cfg.competitors) console.log(`  ${c.id.padEnd(22)} ${c.install}`);
    return;
  }

  const order =
    tierArg === "S" ? ["S"] : tierArg === "A" ? ["S", "A"] : ["S", "A", "B"];
  const selected: Array<{ tier: string; t: Target }> = [];
  for (const tier of order) {
    for (const t of cfg.tiers[tier] || []) {
      if (only && t.id !== only) continue;
      selected.push({ tier, t });
    }
  }

  if (!selected.length) {
    console.error("No targets selected. Use --list or --only <id>.");
    process.exit(1);
  }

  console.log(
    `Benchmark: ${selected.length} target(s) × Tome${tomeOnly ? "" : " + peers"}`
  );
  console.log(`Targets: ${selected.map((x) => x.t.id).join(", ")}`);
  console.log(`Queries: ${cfg.queries.map((q) => q.id).join(", ")}\n`);

  const rows: BenchRow[] = [];

  for (const { tier, t } of selected) {
    console.log(`\n======== ${t.name} (${t.id}) [tier ${tier}] ========`);
    let root: string;
    try {
      if (skipClone) {
        root = t.kind === "local" ? (await import("./lib/paths.ts")).TOME_ROOT : targetDir(t.id);
        if (!existsSync(root)) {
          console.error(`Missing ${root}; drop --skip-clone or clone first.`);
          continue;
        }
      } else {
        root = prepareTarget(t, force);
      }
    } catch (e: any) {
      console.error(`Prepare failed: ${e.message || e}`);
      continue;
    }

    console.log(`Tome measure ${root} …`);
    const metrics = measureRepo(root, cfg.queries);
    console.log(
      `  init ${metrics.initOk ? "ok" : "FAIL"} ${metrics.initMs}ms  files=${metrics.files} symbols=${metrics.symbols}`
    );
    for (const q of metrics.queries) {
      console.log(
        `  tome ${q.id}: ${q.ok ? q.usedTokens + " tok" : "ERR"}  ${q.ms}ms`
      );
    }

    let peers: PeerResult[] = [];
    if (!tomeOnly) {
      console.log(`  peers …`);
      peers = runAllPeers(root, { skipRepomix });
      for (const p of peers) {
        const tok = p.tokens != null ? `${p.tokens} tok` : p.status;
        console.log(`  ${p.tool}: ${tok}  ${p.ms}ms${p.note ? " — " + p.note.slice(0, 60) : ""}`);
      }
    }

    rows.push({ targetId: t.id, targetName: t.name, tier, metrics, peers });
  }

  if (!rows.length) {
    console.error("No successful runs.");
    process.exit(1);
  }

  const { json, md } = writeResults(rows);
  console.log(`\nWrote:\n  ${json}\n  ${md}`);

  // Compact end table
  console.log("\n--- orient tokens / savings vs raw_dump ---");
  for (const row of rows) {
    const orient = row.metrics.queries.find((q) => q.id === "orient")?.usedTokens;
    const dump = row.peers.find((p) => p.tool === "raw_dump")?.tokens;
    const sav =
      orient != null && dump
        ? `${((1 - orient / dump) * 100).toFixed(1)}%`
        : "—";
    console.log(
      `  ${row.targetId.padEnd(14)} orient=${String(orient ?? "—").padStart(6)}  dump=${String(dump ?? "—").padStart(8)}  save=${sav}`
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
