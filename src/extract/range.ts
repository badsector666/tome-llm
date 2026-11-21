/** Structure scans over masked source: parameter lists and declaration end lines. */

const MAX_LINES = 4000; // safety cap; real declarations end long before this
const CONT_END = /(?:[,+\-*/%&|^?:=<>.]|=>)\s*$/; // statement continues on the next line
const CONT_START = /^\s*(?:[{.?:|&+\-*/%=,]|\?\?)/; // next line continues this statement

export type Params = { params: string; endLine: number; rest: string };

/** Shared allowance of characters that end-line scans may read per file; keeps pathological input linear. */
export type Work = { left: number };
export const workFor = (contentLength: number): Work => ({ left: Math.max(2_000_000, contentLength * 16) });

/** Parameter text for the "(" at (line i, col): depth from masked text, characters from raw text. `rest` is masked. */
export function readParams(raw: string[], masked: string[], i: number, col: number): Params | null {
  let depth = 0;
  let out = "";
  for (let n = i; n < Math.min(raw.length, i + 12); n++) {
    const start = n === i ? col : 0;
    const m = masked[n];
    for (let k = start; k < m.length; k++) {
      const ch = m[k];
      if (ch === "(") {
        depth++;
        if (depth === 1) continue;
      } else if (ch === ")") {
        depth--;
        if (depth === 0) {
          const params = out.replace(/\s+/g, " ").replace(/,\s*$/, "").trim();
          return { params, endLine: n, rest: m.slice(k + 1) };
        }
      }
      out += raw[n][k];
    }
    out += " ";
  }
  return null;
}

/** Next line with code on it (masked), or null at end of file. */
export function nextCode(masked: string[], from: number): string | null {
  for (let i = from; i < masked.length; i++) if (masked[i].trim()) return masked[i];
  return null;
}

/**
 * 1-based last line of the declaration whose scan starts at 0-based `from` (`first` replaces that line's text).
 * Brace bodies end where braces rebalance; expression bodies end at `;` or when nothing continues the statement.
 */
export function findEnd(masked: string[], from: number, first?: string, work?: Work): number {
  let depth = 0;
  let sawBrace = false;
  const limit = Math.min(masked.length, from + MAX_LINES);
  for (let i = from; i < limit; i++) {
    const code = i === from && first !== undefined ? first : masked[i];
    if (work && (work.left -= code.length + 1) < 0) break; // allowance spent: fall back below
    for (const ch of code) {
      if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth--;
      else if (ch === "{") { depth++; sawBrace = true; }
      else if (ch === "}") depth--;
    }
    if (depth > 0) continue;
    if (sawBrace || /;\s*$/.test(code)) return i + 1;
    if (CONT_END.test(code)) continue;
    const next = nextCode(masked, i + 1);
    if (next === null || !CONT_START.test(next)) return i + 1;
  }
  return Math.min(masked.length, from + 40);
}
