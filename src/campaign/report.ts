/** Human-readable campaign summary. */

import type { CampaignResult } from "./types.ts";

export function formatCampaignReceipt(r: CampaignResult): string {
  const lines = [
    `campaign ${r.id} purpose=${r.purpose.slice(0, 60)}`,
    `used=${r.usedTokens} phases=${r.phases.length}`,
  ];
  for (const p of r.phases) {
    lines.push(
      `  ${p.id} [${p.silent ? "silent" : "open"}] kept=${p.mat.receipt.kept.length} tok=${p.mat.usedTokens}`
    );
  }
  return lines.join("\n");
}
