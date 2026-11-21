/** Deterministic task classifier: ordered rules over the word lists in vocab.ts, first match wins. No model: same goal → same lane. */

import * as v from "./vocab.ts";

export type LaneId = "review" | "rename" | "debug" | "test" | "edit" | "lookup";

export function classify(goal: string): LaneId {
  if (v.REVIEW.test(goal)) return "review";
  if (v.RENAME_LEAD.test(goal)) return "rename";
  if (v.TEST_LEAD.test(goal)) return "test";
  if (v.DEBUG_LEAD.test(goal)) return "debug";
  if (v.EDIT_LEAD.test(goal)) return v.TEST.test(goal) ? "test" : "edit"; // new or changed code, even when it mentions errors or renames
  if (v.RENAME.test(goal)) return "rename";
  if (v.WHY_DEBUG.test(goal)) return "debug"; // "why is/are/does…" asks about a failure, not the code
  if (v.LOOKUP_LEAD.test(goal)) return "lookup"; // a question about a thing wins over words like "failing" in its subject
  if (v.MEASURE.test(goal)) return "debug"; // "off by a cent", "drifts", "comes out stretched"
  if (v.HARD_DEBUG.test(goal)) return "debug";
  if (v.SOFT_DEBUG.test(goal)) return "debug";
  if (v.SYMPTOM.test(goal)) return "debug";
  if (v.STATEMENT.test(goal) && goal.trim().split(/\s+/).length >= 5) return "debug"; // a bare noun phrase ("the payments handler") is a lookup
  if (v.WEAK_DEBUG.test(goal)) return "debug";
  if (v.TEST.test(goal)) return "test";
  return v.EDIT.test(goal) ? "edit" : "lookup";
}
