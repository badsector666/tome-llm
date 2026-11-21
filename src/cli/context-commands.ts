/** Context commands: focus, cascade, slice. */

import { materialize } from "../core/focus.ts";
import { DEFAULT_BUDGET } from "../core/position.ts";
import { formatReceipt } from "../core/receipt.ts";
import { sliceSymbol } from "../core/slice.ts";
import { defaultCascade } from "../campaign/plan.ts";
import { loadCascadeDef } from "../campaign/def.ts";
import { runCampaign } from "../campaign/run.ts";
import { formatCampaignReceipt } from "../campaign/report.ts";
import { materializeDiff } from "../core/diff.ts";
import { requireReady } from "./commands.ts";
import type { Args } from "./args.ts";

export async function cmdFocus(root: string, a: Args) {
  requireReady(root);
  const query = a.positional.join(" ") || undefined;
  const mat = materialize(root, { query, maxTokens: a.num("--budget", DEFAULT_BUDGET) });
  if (!mat) { console.error("Failed"); process.exit(1); }
  if (a.has("--json")) {
    console.log(JSON.stringify({
      position: mat.position, usedTokens: mat.usedTokens, context: mat.context, receipt: mat.receipt,
    }, null, 2));
    return;
  }
  console.log(mat.context);
  console.error(`\n# used ${mat.usedTokens} tokens | focus: ${mat.position.focus.join(", ")}`);
  if (a.has("--receipt")) console.error("\n" + formatReceipt(mat.receipt));
}

/** Multi-pass cascade: survey → select → isolate under one budget. */
export async function cmdCascade(root: string, a: Args) {
  requireReady(root);
  const purpose = a.positional.join(" ") || "understand codebase";
  const planFile = a.value("--plan");
  let campaign;
  try {
    campaign = planFile ? loadCascadeDef(root, planFile, a.num("--budget", 900)) : defaultCascade(purpose, a.num("--budget", 900));
  } catch (e) { console.error(`tome: ${(e as Error).message}`); process.exit(1); }
  const r = runCampaign(root, campaign!);
  if (!r) { console.error("cascade failed"); process.exit(1); }
  if (a.has("--json")) {
    console.log(JSON.stringify({
      id: r.id, purpose: r.purpose, usedTokens: r.usedTokens,
      focus: r.position.focus, context: r.context,
      phases: r.phases.map((p) => ({ id: p.id, goal: p.goal, kept: p.mat.receipt.kept, tok: p.mat.usedTokens })),
    }, null, 2));
    return;
  }
  console.log(r.context);
  console.error("\n" + formatCampaignReceipt(r));
  console.error(`# focus: ${r.position.focus.join(", ")}`);
}


export async function cmdSlice(root: string, a: Args) {
  const ref = a.positional[0];
  if (!ref) { console.error("usage: tome slice path[:symbol] [--budget N]"); process.exit(1); }
  const r = sliceSymbol(root, ref, a.num("--budget", 400));
  if (!r.ok) { console.error(r.text); process.exit(1); }
  console.log(r.text);
  console.error(`\n# used ${r.used} tokens${r.hash ? ` | h:${r.hash}` : ""}`);
}

/** `tome diff [ref]`: changed symbols, their bodies, who is affected, which tests apply. Works without an index (no impact/tests then). */
export async function cmdDiff(root: string, a: Args) {
  const r = materializeDiff(root, { base: a.positional[0], maxTokens: a.value("--budget") === undefined ? undefined : a.num("--budget", 1200) });
  if ("error" in r) { console.error(`tome: ${r.error}`); process.exit(1); }
  if (a.has("--json")) { console.log(JSON.stringify(r, null, 2)); return; }
  console.log(r.context);
  console.error(`\n# used ${r.usedTokens} tokens | ${r.files.length} changed file(s)`);
}
