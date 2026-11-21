/** Built-in multi-pass plans. Technical phases, not metaphors. */

import type { CampaignDef } from "./types.ts";
import { normalizeBudget } from "../core/tokens.ts";

/**
 * Three sequential passes under one budget:
 *   survey  — orient on structure / entry points
 *   select  — pull related modules via rank + import edges
 *   isolate — bodies of the exact symbols needed (not another skeleton)
 */
export function defaultCascade(purpose: string, rawBudget: number = 900): CampaignDef {
  const budget = normalizeBudget(rawBudget, 900);
  const b1 = Math.floor(budget * 0.25);
  const b2 = Math.floor(budget * 0.35);
  const b3 = budget - b1 - b2;
  return {
    id: "cascade",
    purpose,
    totalBudget: budget,
    phases: [
      { id: "survey", goal: "orient on structure and entry points", budget: b1, query: purpose },
      { id: "select", goal: "select related modules and edges", budget: b2, query: purpose },
      { id: "isolate", goal: "isolate exact symbols for the task", budget: b3, query: purpose, bodies: true },
    ],
  };
}
