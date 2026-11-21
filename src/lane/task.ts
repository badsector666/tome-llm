/** `tome task`: goal in, lane + budgeted context + exact next calls out. The model never has to plan. */

import { materialize } from "../core/focus.ts";
import { loadSnapshot } from "../snapshot/store.ts";
import { queryTokens } from "../core/query.ts";
import { buildIndex, idfWeights, symbolScore } from "../core/score.ts";
import { classify } from "./classify.ts";
import { LANES } from "./lanes.ts";
import { saveChoices } from "./choices.ts";
import type { Effort } from "./lanes.ts";

export type TaskResult = {
  lane: string; effort: Effort; tier: string; usedTokens: number;
  context: string; choices: Record<string, string>; next: string[];
};

/** When the goal already names an indexed symbol the model needs a pointer, not a survey: spend less. */
const NAMED_BUDGET = 250;
function namesSymbol(root: string, goal: string): boolean {
  const snap = loadSnapshot(root);
  const names = new Set(Object.values(snap?.symbols ?? {}).map((s) => s.name.slice(s.name.lastIndexOf(".") + 1)));
  return (goal.match(/[A-Za-z_$][\w$]*/g) ?? []).some((w) => w.length > 3 && names.has(w) && !VERBS.test(w));
}

const VERBS = /^(add|change|update|implement|fix|refactor|remove|delete|replace|create|write|make|modify|support|move|rename|test|tests|bug|error|the|for|and|with|from|into)$/;

/** Focus gives files; edits need symbols. Score each symbol of the focused files against the goal's words (same scorer as file ranking); fall back to the files' own symbols. */
function symbolRefs(root: string, goal: string, focus: string[]): string[] {
  const direct = focus.filter((f) => f.includes(":"));
  if (direct.length) return direct;
  const snap = loadSnapshot(root);
  if (!snap) return focus;
  const tokens = queryTokens((goal.match(/[A-Za-z0-9_$]+/g) ?? []).filter((w) => !VERBS.test(w)).join(" "));
  const w = idfWeights(buildIndex(snap), tokens);
  const inFocus = Object.entries(snap.symbols).filter(([, s]) => focus.includes(s.path));
  const scored = inFocus.map(([k, s]) => ({ k, sc: symbolScore(s.name, tokens, w), span: s.end - s.start }));
  const hit = scored.filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc || a.span - b.span || a.k.localeCompare(b.k));
  const refs = (hit.length ? hit : scored).map((x) => x.k);
  return refs.length ? refs : focus;
}

export function runTask(root: string, goal: string, maxTokens?: number): TaskResult | null {
  const lane = LANES[classify(goal)];
  const mat = materialize(root, { query: goal, maxTokens: maxTokens ?? (namesSymbol(root, goal) ? Math.min(lane.budget, NAMED_BUDGET) : lane.budget) });
  if (!mat) return null;
  const refs = symbolRefs(root, goal, mat.position.focus);
  const choices = saveChoices(root, refs);
  const top = choices.A ?? "<path:symbol>";
  const pick = Object.entries(choices).map(([k, v]) => `${k}) ${v}`).join("  ");
  const next = [...lane.next(top), ...(pick ? [`pick by letter: ${pick}`] : [])];
  return { lane: lane.id, effort: lane.effort, tier: lane.tier, usedTokens: mat.usedTokens, context: mat.context, choices, next };
}

export function formatTask(r: TaskResult): string {
  return [r.context, "", `# lane: ${r.lane} | effort: ${r.effort} | model: ${r.tier} | ${r.usedTokens} tok`, ...r.next.map((n) => `next: ${n}`)].join("\n");
}
