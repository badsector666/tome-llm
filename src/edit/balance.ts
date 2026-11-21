/** Structure guard: a code edit must leave the file's bracket balance (parens, brackets, braces), quote parity (languages where quotes always pair) and merge-conflict markers as they were. Strings and comments are masked out first, so brackets inside them do not count. */

import { extname } from "path";
import { maskedLinesFor } from "../extract/lang.ts";
import { interpolations } from "./template.ts";

/** Quotes always pair in these; Rust lifetimes, Ruby symbols and the like make parity meaningless elsewhere. */
const QUOTE_PAIRS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".java", ".cs", ".c", ".h", ".cc", ".cpp", ".hpp", ".php", ".kt"]);
const TEMPLATES = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const MARKER = /^(?:<{7}|={7}|>{7})(?: |$)/m;

export function balance(path: string, content: string): number[] {
  const ext = extname(path).toLowerCase();
  const text = (maskedLinesFor(path, content) ?? content.split("\n")).join("\n") + (TEMPLATES.has(ext) ? `\n${interpolations(content)}` : "");
  const n = (open: string, close: string) => text.split(open).length - text.split(close).length;
  const parity = (q: string) => (QUOTE_PAIRS.has(ext) ? (text.split(q).length - 1) % 2 : 0);
  return [n("(", ")"), n("[", "]"), n("{", "}"), parity('"'), parity("'"), parity("`")];
}

export const sameBalance = (path: string, before: string, after: string): boolean =>
  balance(path, before).join() === balance(path, after).join() && (MARKER.test(after) ? MARKER.test(before) : true);
