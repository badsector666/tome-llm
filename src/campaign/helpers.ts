/** Small shared helpers for campaign runners (kept out of the runner so it stays under the LOC cap). */

import { emptyReceipt } from "../core/receipt.ts";
import type { Materialized } from "../core/focus.ts";
import type { Position } from "../core/types.ts";

export const MAX_CARRY = 16;

export function filterExpose(focus: string[], expose?: string[]): string[] {
  if (!expose?.length) return focus;
  return focus.filter((p) => expose.some((e) => p === e || p.startsWith(e) || e.startsWith(p)));
}

/** A bodies pass has no ranking receipt; wrap what it produced in the same shape. */
export function pinnedMat(query: string, budget: number, hash: string, ctx: string, used: number, paths: string[]): Materialized {
  const receipt = { ...emptyReceipt(budget, query), used, kept: paths };
  const position: Position = { snapshotHash: hash, focus: paths, delta: [], budget: budget - used, ts: Date.now() };
  return { position, context: ctx, usedTokens: used, receipt };
}
