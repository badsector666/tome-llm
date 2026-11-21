#!/usr/bin/env bun
/**
 * Pre-clone all (or selected) targets with repair. Run before offline benches.
 *
 *   bun bench/prepare.ts
 *   bun bench/prepare.ts --tier A
 *   bun bench/prepare.ts --force
 */

import { loadTargets, prepareTarget } from "./lib/clone.ts";

function arg(f: string) {
  return process.argv.includes(f);
}
function argValue(f: string) {
  const i = process.argv.indexOf(f);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const tierArg = (argValue("--tier") || "B").toUpperCase();
const force = arg("--force");
const only = argValue("--only");
const order = tierArg === "S" ? ["S"] : tierArg === "A" ? ["S", "A"] : ["S", "A", "B"];
const cfg = loadTargets();

for (const tier of order) {
  for (const t of cfg.tiers[tier] || []) {
    if (only && t.id !== only) continue;
    if (t.kind === "local") {
      console.log(`skip local ${t.id}`);
      continue;
    }
    console.log(`\nprepare ${t.id}…`);
    try {
      const root = prepareTarget(t, force);
      console.log(`  ok → ${root}`);
    } catch (e: any) {
      console.error(`  FAIL ${t.id}: ${e.message || e}`);
    }
  }
}
console.log("\ndone. Next: bun bench/run.ts --skip-clone");
