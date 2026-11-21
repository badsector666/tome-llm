/** Summaries of the usage log: what tome delivered, per tool and per lane. Measures delivered tokens only (estimates), never billed or thinking tokens. */

import type { Call } from "./log.ts";

export type Row = { key: string; calls: number; inTok: number; outTok: number };

function group(calls: Call[], key: (c: Call) => string | undefined): Row[] {
  const m = new Map<string, Row>();
  for (const c of calls) {
    const k = key(c);
    if (!k) continue;
    const r = m.get(k) ?? { key: k, calls: 0, inTok: 0, outTok: 0 };
    r.calls++; r.inTok += c.inTok; r.outTok += c.outTok;
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.outTok - a.outTok);
}

export const byTool = (calls: Call[]) => group(calls, (c) => c.tool);
export const byLane = (calls: Call[]) => group(calls, (c) => c.lane);

export function formatStats(calls: Call[]): string {
  if (!calls.length) return "no calls logged yet (MCP calls and CLI edit/replace/rename/batch are recorded)";
  const line = (r: Row) => `${r.key.padEnd(14)} ${String(r.calls).padStart(5)} calls  in ${String(r.inTok).padStart(7)}  out ${String(r.outTok).padStart(7)}`;
  const lanes = byLane(calls);
  return ["tool           (tokens are estimates of what tome received / delivered)", ...byTool(calls).map(line), ...(lanes.length ? ["", "lane", ...lanes.map(line)] : [])].join("\n");
}
