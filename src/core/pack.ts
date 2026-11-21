/** Budgeted packing in rank order, with a receipt of every keep/drop decision. */

import { join } from "path";
import { estimateTokens, clipToTokens } from "./tokens.ts";
import { skeletonParts } from "../extract/skeleton.ts";
import { queryTokens } from "./query.ts";
import { trimByRelevance } from "./trim.ts";
import { readText } from "../snapshot/walk.ts";
import { emptyReceipt } from "./receipt.ts";
import type { Snapshot } from "./types.ts";
import type { Receipt, ReceiptItem } from "./receipt.ts";

const MIN_TRIM_TOKENS = 12; // don't bother squeezing a file into less room than this
const SEP = 1; // tokens charged for the blank line that joins two blocks

/** `focus` must already be in rank order: most relevant files get budget first. */
export function packContext(
  root: string,
  snap: Snapshot,
  focus: string[],
  budget: number,
  header: string,
  query?: string,
  scores?: Map<string, number>
): { context: string; used: number; kept: string[]; receipt: Receipt } {
  const receipt = emptyReceipt(budget, query);
  receipt.headerCost = estimateTokens(header);

  const tokens = queryTokens(query ?? "");
  const blocks: { path: string; text: string }[] = [];
  let used = receipt.headerCost;
  const items: ReceiptItem[] = [];
  const note = (path: string, cost: number, isKept: boolean, reason: string) =>
    items.push({ path, cost, kept: isKept, reason, score: scores?.get(path) });

  for (const p of focus) {
    if (snap.tree[p]?.kind !== "file") continue;
    const { imports, entries } = skeletonParts(p, readText(join(root, p)));
    if (!imports && !entries.length) { note(p, 0, false, "empty-skeleton"); continue; }

    const body = [...(imports ? [`i:${imports}`] : []), ...entries.map((e) => e.sig)].join("\n");
    const text = `${p}\n${body}`;
    const cost = estimateTokens(text) + SEP;
    if (used + cost <= budget) {
      blocks.push({ path: p, text });
      used += cost;
      note(p, cost, true, "packed");
      continue;
    }

    const room = budget - used - SEP;
    const trimmed = room >= MIN_TRIM_TOKENS ? trimByRelevance(p, entries, room, tokens) : null;
    if (trimmed) {
      const c = estimateTokens(trimmed) + SEP;
      blocks.push({ path: p, text: trimmed });
      used += c;
      note(p, c, true, "trimmed");
    } else {
      note(p, cost, false, "over-budget");
    }
  }

  // The estimator is not perfectly additive: make the delivered text itself the authority.
  let head = clipToTokens(header, budget);
  const render = () => [head, ...blocks.map((b) => b.text)].filter(Boolean).join("\n\n");
  let context = render();
  while (blocks.length && estimateTokens(context) > budget) {
    const dropped = blocks.pop()!;
    const it = items.find((i) => i.path === dropped.path && i.kept)!;
    it.kept = false;
    it.reason = "over-budget";
    context = render();
  }
  used = estimateTokens(context);
  const kept = blocks.map((b) => b.path);

  receipt.used = used;
  receipt.kept = kept;
  receipt.dropped = items.filter((i) => !i.kept).map((i) => i.path);
  receipt.items = items;
  return { context, used, kept, receipt };
}

/** Complete skeletons of selected files (no query trimming), within `room` tokens. Whole files only. */
export function fullSkeletonExport(
  root: string,
  snap: Snapshot,
  paths: string[],
  room: number,
  heading = "## full-skeleton"
): string {
  if (room <= 0 || !paths.length) return "";
  const blocks: string[] = [];
  let used = estimateTokens(heading) + SEP;
  for (const p of paths) {
    if (snap.tree[p]?.kind !== "file") continue;
    const { imports, entries } = skeletonParts(p, readText(join(root, p)));
    if (!imports && !entries.length) continue;
    const body = [...(imports ? [`i:${imports}`] : []), ...entries.map((e) => e.sig)].join("\n");
    const text = `${p}\n${body}`;
    const cost = estimateTokens(text) + SEP;
    if (used + cost > room) continue; // never ship half a signature
    blocks.push(text);
    used += cost;
  }
  return blocks.length ? `${heading}\n${blocks.join("\n\n")}` : "";
}
