/** One verdict for "may this edit be written?": structure first (brackets, quotes, markers), then syntax if it parsed before. Returns the reason to refuse, or null. */

import { sameBalance } from "./balance.ts";
import { syntaxError } from "./syntax.ts";
import { syntaxErrorCount } from "./syntax-cc.ts";
import { treeSyntaxError } from "./syntax-tree.ts";

export function refuse(path: string, before: string, after: string): string | null {
  if (!sameBalance(path, before, after)) return "brackets/quotes do not balance with the old code";
  if (syntaxError(path, before) === null) { const e = syntaxError(path, after); if (e) return `the result has a syntax error (${e})`; }
  if (treeSyntaxError(path, before) === null) { const e = treeSyntaxError(path, after); if (e) return `the result has a syntax error (${e})`; }
  const b = syntaxErrorCount(path, before);
  if (b !== null) { const a = syntaxErrorCount(path, after); if (a !== null && a > b) return `the result adds ${a - b} syntax error(s) the compiler front end reports`; }
  return null;
}
