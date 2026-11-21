/** Focus: rank → pack under a token budget, record history, return a receipt. */

import { createPosition, serializePosition, DEFAULT_BUDGET } from "./position.ts";
import { estimateTokens, normalizeBudget } from "./tokens.ts";
import { rankScored } from "./rank.ts";
import { packContext } from "./pack.ts";
import { loadSnapshot } from "../snapshot/store.ts";
import { gitLogPaths, gitDelta } from "../adapters/git.ts";
import { loadHistory, recentFocusPaths, recordFromPosition } from "./history.ts";
import { deltaLine } from "./delta.ts";
import { formatReceipt } from "./receipt.ts";
import type { Position, Snapshot } from "./types.ts";
import type { Receipt } from "./receipt.ts";

export type FocusRequest = {
  query?: string;
  paths?: string[];
  maxTokens?: number;
  exclude?: string[]; // files already shown (still count as seeds for import expansion)
  record?: boolean; // write history (default true)
};

export type Materialized = {
  position: Position;
  context: string;
  usedTokens: number;
  receipt: Receipt;
};

function fallbackFiles(snap: Snapshot, exclude: ReadonlySet<string>): string[] {
  return Object.keys(snap.tree)
    .filter((p) => snap.tree[p].kind === "file" && !exclude.has(p))
    .slice(0, 6);
}

export function materialize(root: string, req: FocusRequest = {}): Materialized | null {
  const snap = loadSnapshot(root);
  if (!snap) return null;

  const budget = normalizeBudget(req.maxTokens, DEFAULT_BUDGET);
  const seed = [...(req.paths || []), ...recentFocusPaths(root, 3)];
  const exclude = new Set(req.exclude);
  const ranked = rankScored(snap, req.query || "", seed, gitLogPaths(root, 15), 10, exclude);
  const scores = new Map(ranked.map((r) => [r.path, r.score]));
  const focus = ranked.length ? ranked.map((r) => r.path) : fallbackFiles(snap, exclude);

  const gd = gitDelta(root);
  const header = [
    `tome:${snap.hash.slice(0, 8)}`,
    `f:${snap.stats.files}`,
    `s:${snap.stats.symbols}`,
    gd.available ? `g:${gd.head}${gd.changed.length ? `+${gd.changed.length}` : ""}` : "",
    deltaLine(root, gd),
  ]
    .filter(Boolean)
    .join(" ");

  const { context, used, kept, receipt } = packContext(
    root, snap, focus, budget, header, req.query, scores
  );

  let finalCtx = context;
  let finalUsed = used;
  if (gd.available && gd.changed.length) {
    const candidate = `${context}\nΔ${gd.changed.slice(0, 6).join(",")}`;
    const cost = estimateTokens(candidate);
    if (cost <= budget) { // only when it truly fits: the delivered text is the authority
      finalCtx = candidate;
      finalUsed = cost;
      receipt.used = cost;
    }
  }

  const pos = createPosition(snap, kept, Math.max(0, budget - finalUsed));
  if (gd.changed.length) pos.delta = gd.changed.slice(0, 12);

  if (req.record !== false) recordFromPosition(root, pos, req.query, finalUsed);
  return { position: pos, context: finalCtx, usedTokens: finalUsed, receipt };
}

/** The compact cursor that travels between turns: last recorded focus + current git delta. */
export function positionString(root: string): string {
  const snap = loadSnapshot(root);
  if (!snap) return "tome:not-ready";
  const lastFocus = loadHistory(root).at(-1)?.focus ?? [];
  const pos = createPosition(snap, lastFocus.filter((p) => snap.tree[p]));
  const gd = gitDelta(root);
  if (gd.changed.length) pos.delta = gd.changed.slice(0, 8);
  return serializePosition(pos);
}

export function materializeWithReceipt(
  root: string,
  req: FocusRequest = {}
): { mat: Materialized; receiptText: string } | null {
  const mat = materialize(root, req);
  if (!mat) return null;
  return { mat, receiptText: formatReceipt(mat.receipt) };
}
