/** Lane table: how much context, how much thinking, which model tier, and the exact next calls. Data, not logic. */

import type { LaneId } from "./classify.ts";

export type Effort = "low" | "medium" | "high";
export type Lane = { id: LaneId; effort: Effort; tier: "small" | "mid" | "large"; budget: number; next: (top: string) => string[] };

const read = (t: string) => `tome_slice ${t}  → body + h:hash`;
const CHECK = "tome_check test  → PASS, or the first failures and their symbols";
const edit = (t: string) => `tome_edit ${t} body=<new body> expect=<h:hash>  (or tome_replace for a one-line change)`;

export const LANES: Record<LaneId, Lane> = {
  lookup: { id: "lookup", effort: "low", tier: "small", budget: 600, next: (t) => ["answer from the context above", `body needed? ${read(t)}`] },
  edit: { id: "edit", effort: "low", tier: "small", budget: 900, next: (t) => [read(t), edit(t), CHECK] },
  rename: { id: "rename", effort: "low", tier: "small", budget: 700, next: (t) => ["tome_refs <old>  → every use", "tome_rename from=<old> to=<new>  (dry run), then again with apply=true", `defined at ${t}`] },
  debug: { id: "debug", effort: "medium", tier: "mid", budget: 1200, next: (t) => [read(t), "find the faulty line, then " + edit(t), CHECK] },
  test: { id: "test", effort: "low", tier: "small", budget: 900, next: (t) => [`tome_diff  → tests that cover a change`, read(t), CHECK] },
  review: { id: "review", effort: "medium", tier: "mid", budget: 1500, next: () => ["tome_diff  → changed symbols, importers, tests to run"] },
};
