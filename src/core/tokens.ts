/** Token estimation shared by packing, slicing and campaigns. */

/** ~3.5–4 chars/token for code; count alphanum runs as words for stability. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const chars = text.length;
  const words = (text.match(/[A-Za-z0-9_$#]+/g) || []).length;
  // blend: char-based floor + word signal so dense code is not under-counted
  return Math.max(1, Math.ceil(chars / 4 + words * 0.15));
}

/** Longest prefix of `text` whose estimate fits `max` tokens ("" when max <= 0). */
export function clipToTokens(text: string, max: number): string {
  if (max <= 0) return "";
  if (estimateTokens(text) <= max) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (estimateTokens(text.slice(0, mid)) <= max) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo);
}

/** A usable token budget: finite, whole, within [0, 1_000_000]; anything else (NaN, ±Infinity, strings, objects) → fallback. */
export function normalizeBudget(x: unknown, fallback: number): number {
  if (typeof x !== "number" || !Number.isFinite(x)) return fallback;
  return Math.min(1_000_000, Math.max(0, Math.floor(x)));
}
