/** Diff-aware focus: what changed (by symbol), the changed bodies, who is affected, which tests apply, under a token budget. */

import { gitDiff } from "../adapters/git-diff.ts";
import { analyze } from "./diff-analyze.ts";
import type { ChangedFile } from "./diff-analyze.ts";
import { loadSnapshot } from "../snapshot/store.ts";
import { sliceSymbol } from "./slice.ts";
import { estimateTokens, clipToTokens, normalizeBudget } from "./tokens.ts";
import { impactOf, testsFor } from "./impact.ts";
import type { Impact } from "./impact.ts";

export const DIFF_BUDGET = 1200;
const SHARE = { changed: 0.4, bodies: 0.35, impact: 0.15, tests: 0.1 }; // unused share rolls into the next section

export type { ChangedFile };
export type DiffRequest = { base?: string; maxTokens?: number };
export type DiffResult = { context: string; usedTokens: number; base: string; files: ChangedFile[]; impact: Impact[]; tests: string[] };

/** Items that fit `limit` tokens (one blank line between items counted); a "…+N label" marker says what was left out. */
function take(items: string[], limit: number, label: string): string[] {
  const out: string[] = [];
  let spent = 0;
  for (const it of items) {
    const cost = estimateTokens(it) + 1;
    if (spent + cost > limit - 4) break; // 4: room for the marker
    out.push(it);
    spent += cost;
  }
  return out.length < items.length && limit >= 6 ? [...out, `…+${items.length - out.length} ${label}`] : out;
}

const fileBlock = (f: ChangedFile) => [
  `${f.path}${f.oldPath ? ` ← ${f.oldPath}` : ""} ${f.status} +${f.added} −${f.removed}`,
  ...f.touched.map((t) => `  ${t.sig}  L${t.start}-${t.end} ×${t.changed}`),
  ...(f.topLevel ? [`  (top level) ×${f.topLevel}`] : []),
  ...(f.removedNames.length ? [`  removed: ${f.removedNames.join(", ")}`] : []),
].join("\n");

export function materializeDiff(root: string, req: DiffRequest = {}): DiffResult | { error: string } {
  const gd = gitDiff(root, req.base);
  if (!gd.available) return { error: gd.message ?? "git unavailable" };
  const budget = normalizeBudget(req.maxTokens, DIFF_BUDGET);
  const files = analyze(root, gd);
  const snap = loadSnapshot(root);
  const skip = new Set(files.flatMap((f) => [f.path, ...(f.oldPath ? [f.oldPath] : [])]));

  const shortNames = (f: ChangedFile) => [...new Set([...f.touched, ...f.removedNames.map((n) => ({ name: n }))].flatMap((t) => [t.name.split(".").pop()!, ...(t.name.includes(".") ? [t.name.split(".")[0]] : [])]))].filter((n) => n.length >= 3);
  const impact = snap ? impactOf(root, snap, files.map((f) => ({ path: f.path, oldPath: f.oldPath, names: shortNames(f) })), skip) : [];
  const tests = snap ? testsFor(snap, files.flatMap((f) => [f.path, ...(f.oldPath ? [f.oldPath] : [])]), skip) : [];

  const nSyms = files.reduce((n, f) => n + f.touched.length, 0);
  const header = clipToTokens(`tome:${snap ? snap.hash.slice(0, 8) : "no-index"} diff:${gd.base} files:${files.length} symbols:${nSyms}`, budget);
  const rest = Math.max(0, budget - estimateTokens(header) - 1);
  let slack = 0;
  const section = (title: string, share: number, build: (limit: number) => string[]): string[] => {
    const limit = Math.floor(rest * share) + slack - estimateTokens(title) - 1;
    const items = limit > 4 ? build(limit) : [];
    slack = Math.max(0, limit - items.reduce((n, i) => n + estimateTokens(i) + 1, 0));
    return items.length ? [title, ...items] : [];
  };

  const changed = section("## changed", SHARE.changed, (l) => take(files.length ? files.map(fileBlock) : [`(no changes vs ${gd.base})`], l, "files"));
  const bodies = section("## bodies", SHARE.bodies, (l) => {
    const syms = files.flatMap((f) => f.touched.map((t) => ({ path: f.path, name: t.name, n: t.changed }))).sort((a, b) => b.n - a.n).slice(0, 40);
    const blocks: string[] = [];
    let spent = 0;
    for (const [i, s] of syms.entries()) {
      const room = l - spent - 6;
      if (room < 20) break;
      const r = sliceSymbol(root, `${s.path}:${s.name}`, Math.min(i === 0 ? 320 : 160, room));
      if (!r.ok) continue;
      blocks.push(r.text);
      spent += estimateTokens(r.text) + 1;
    }
    return blocks;
  });
  const impactLines = impact.map((i) => `${i.path} — ${i.uses.length ? "uses " + i.uses.join(", ") : "imports " + i.of}`);
  const impactSec = section("## impact", SHARE.impact, (l) => take(snap ? impactLines : ["(no index: run `tome init` for importers and tests)"], l, "files"));
  const testSec = section("## tests", SHARE.tests, (l) => take(tests, l, "tests"));

  // The estimator is not perfectly additive: the delivered text is the authority, trimmed from the lowest priority up.
  const secs = [changed, bodies, impactSec, testSec];
  const render = () => [header, ...secs.filter((s) => s.length).map((s) => s.join("\n"))].filter(Boolean).join("\n\n");
  let context = render();
  for (let i = secs.length - 1; i >= 0 && estimateTokens(context) > budget; i--) {
    while (secs[i].length > 1 && estimateTokens(context) > budget) { secs[i].pop(); context = render(); }
    if (estimateTokens(context) > budget && secs[i].length) { secs[i] = []; context = render(); }
  }
  context = clipToTokens(context, budget);
  return { context, usedTokens: estimateTokens(context), base: gd.base, files, impact, tests };
}
