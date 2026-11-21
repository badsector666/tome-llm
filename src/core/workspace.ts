/** Workspace: treat several roots as one virtual workspace. */

import { detect } from "../snapshot/detect.ts";
import { init } from "../snapshot/init.ts";
import { update } from "../snapshot/update.ts";
import { materialize } from "./focus.ts";
import type { Materialized } from "./focus.ts";
import { recordFromPosition } from "./history.ts";
import type { DetectResult, Snapshot, InitOptions } from "./types.ts";

export function detectMany(roots: string[]): DetectResult[] {
  return roots.map((r) => detect(r));
}

export async function initMany(roots: string[], opts: InitOptions = {}): Promise<Snapshot[]> {
  const out: Snapshot[] = [];
  for (const r of roots) out.push(await init({ ...opts, root: r }));
  return out;
}

export async function updateMany(roots: string[], opts: InitOptions = {}) {
  const out = [];
  for (const r of roots) out.push(await update({ ...opts, root: r }));
  return out;
}

/** Materialize from the best-matching root for a query (only the winner records history). */
export function materializeMulti(
  roots: string[],
  req: { query?: string; maxTokens?: number } = {}
): Materialized | null {
  let best: { root: string; mat: Materialized } | null = null;
  let bestScore = -1;
  for (const root of roots) {
    const mat = materialize(root, { ...req, record: false });
    if (!mat) continue;
    // relevance wins: total rank score of what was kept (fallback files score 0)
    const score = mat.receipt.items.reduce((n, i) => n + (i.kept ? i.score ?? 0 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = { root, mat };
    }
  }
  if (!best) return null;
  recordFromPosition(best.root, best.mat.position, req.query, best.mat.usedTokens);
  return best.mat;
}
