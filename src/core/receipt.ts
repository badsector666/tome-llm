/** Materialize receipt — audit of what was kept / dropped / why. */

export type ReceiptItem = {
  path: string;
  cost: number;
  kept: boolean;
  reason: string; // packed | trimmed | over-budget | empty-skeleton
  score?: number;
};

export type Receipt = {
  budget: number;
  used: number;
  kept: string[];
  dropped: string[];
  items: ReceiptItem[];
  headerCost: number;
  query?: string;
};

export function emptyReceipt(budget: number, query?: string): Receipt {
  return { budget, used: 0, kept: [], dropped: [], items: [], headerCost: 0, query };
}

export function formatReceipt(r: Receipt): string {
  const lines = [
    `receipt budget=${r.budget} used=${r.used} kept=${r.kept.length} dropped=${r.dropped.length}`,
  ];
  if (r.query) lines.push(`q:${r.query}`);
  for (const it of r.items) {
    const mark = it.kept ? "+" : "-";
    lines.push(`${mark} ${it.path} tok=${it.cost} ${it.reason}`);
  }
  return lines.join("\n");
}
