/** Campaign runner: passes under one budget; later passes add new material instead of repeating earlier ones. */

import { materialize } from "../core/focus.ts";
import type { FocusRequest, Materialized } from "../core/focus.ts";
import { pinBodies } from "../core/pin.ts";
import { recordFromPosition } from "../core/history.ts";
import { estimateTokens, clipToTokens } from "../core/tokens.ts";
import { fullSkeletonExport } from "../core/pack.ts";
import { loadSnapshot } from "../snapshot/store.ts";
import type { Receipt } from "../core/receipt.ts";
import type { Position } from "../core/types.ts";
import type { PhaseResult, CampaignDef, CampaignResult } from "./types.ts";
import { MAX_CARRY, filterExpose, pinnedMat } from "./helpers.ts";

export function runCampaign(root: string, campaign: CampaignDef): CampaignResult | null {
  const results: PhaseResult[] = [];
  const receipts: Receipt[] = [];
  const shown = new Set<string>();
  let carry: string[] = [];
  let used = 0;
  let slack = 0; // budget a pass did not spend rolls into the next one
  const totalBudget = campaign.totalBudget ?? 1200;

  const header = clipToTokens(`campaign:${campaign.id} phases:${campaign.phases.length}`, totalBudget);
  const contextParts: string[] = [header];
  used += estimateTokens(header) + 1; // +1: the blank line that joins each block
  let sawHeader = false; // the first pass keeps the tome header line; later ones drop their copy

  for (const phase of campaign.phases) {
    if (used >= totalBudget) break;
    const label = `## ${phase.id}: ${phase.goal}\n`;
    const allowed = Math.min(phase.budget + slack, totalBudget - used) - estimateTokens(label);
    if (allowed <= 0) continue;
    const query = phase.query || phase.goal;

    let mat: Materialized;
    let text: string;
    if (phase.bodies) {
      const pin = pinBodies(root, query, carry, allowed);
      if (!pin) continue;
      mat = pinnedMat(query, allowed, pin.hash, pin.context, pin.used, pin.paths);
      text = pin.context;
    } else {
      const req: FocusRequest = {
        query,
        paths: [...(phase.paths || []), ...carry],
        exclude: [...shown],
        maxTokens: allowed,
        record: false, // one history entry per campaign, written below
      };
      const m = materialize(root, req);
      if (!m) continue;
      mat = m;
      text = m.context.split("\n\n").slice(sawHeader ? 1 : 0).join("\n\n");
      sawHeader = true;
    }
    for (const p of mat.receipt.kept) shown.add(p);

    const exposed = filterExpose(mat.position.focus, phase.expose);
    carry = [...new Set([...carry, ...exposed])].slice(0, MAX_CARRY);
    results.push({ id: phase.id, goal: phase.goal, mat, exposed, silent: !!phase.silent });
    receipts.push(mat.receipt);

    let spent = 0;
    if (!phase.silent && text.trim()) {
      const block = label + text;
      const cost = estimateTokens(block) + 1;
      if (used + cost <= totalBudget) {
        contextParts.push(block);
        used += cost;
        spent = cost;
      }
    }
    slack = Math.max(0, allowed + estimateTokens(label) - spent);
  }

  if (campaign.fullSkeleton && shown.size) {
    const snap = loadSnapshot(root);
    const extra = snap ? fullSkeletonExport(root, snap, [...shown], totalBudget - used - 1) : "";
    if (extra) { contextParts.push(extra); used += estimateTokens(extra) + 1; }
  }

  // The estimator is not perfectly additive: verify the delivered text itself and drop trailing blocks if needed.
  let context = contextParts.filter(Boolean).join("\n\n");
  while (contextParts.length > 1 && estimateTokens(context) > totalBudget) {
    contextParts.pop();
    context = contextParts.filter(Boolean).join("\n\n");
  }
  used = estimateTokens(context);

  const last = results[results.length - 1];
  const position: Position = last
    ? { ...last.mat.position, focus: carry.slice(0, 12), budget: Math.max(0, totalBudget - used) }
    : { snapshotHash: "none", focus: [], delta: [], budget: totalBudget, ts: Date.now() };

  if (last) recordFromPosition(root, position, campaign.purpose, used);

  return {
    id: campaign.id,
    purpose: campaign.purpose,
    phases: results,
    context,
    usedTokens: used,
    position,
    receipts,
  };
}
