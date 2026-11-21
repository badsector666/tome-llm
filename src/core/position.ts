/** Position: the only object the LLM needs between turns. Extreme minimal. */

import type { Position, Snapshot } from "./types.ts";

export const DEFAULT_BUDGET = 800; // smallest practical starting budget

export function createPosition(
  snap: Snapshot,
  focus: string[] = [],
  budget: number = DEFAULT_BUDGET
): Position {
  return {
    snapshotHash: snap.hash,
    focus: focus.slice(0, 12), // hard cap for minimal tokens
    delta: [],
    budget,
    ts: Date.now(),
  };
}

/** Serialize Position to the absolute minimal string for LLM injection. */
export function serializePosition(pos: Position): string {
  const f = pos.focus.join(",");
  const d = pos.delta.length ? `|Δ${pos.delta.join(",")}` : "";
  return `tome:${pos.snapshotHash.slice(0, 8)}|f:${f}${d}|b:${pos.budget}`;
}

export function parsePosition(s: string): Position | null {
  if (!s.startsWith("tome:")) return null;
  try {
    const [hashPart, rest] = s.slice(5).split("|f:");
    const parts = (rest || "").split("|");
    const focus = (parts[0] || "").split(",").filter(Boolean);
    let delta: string[] = [];
    let budget = DEFAULT_BUDGET;
    for (const p of parts.slice(1)) {
      if (p.startsWith("Δ")) delta = p.slice(1).split(",").filter(Boolean);
      if (p.startsWith("b:")) budget = parseInt(p.slice(2), 10) || DEFAULT_BUDGET;
    }
    return { snapshotHash: hashPart, focus, delta, budget, ts: Date.now() };
  } catch {
    return null;
  }
}
