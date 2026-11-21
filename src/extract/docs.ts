/** File summaries for ranking: the header comment/docstring plus each symbol's first doc line, language-agnostic. */

import type { SymbolLoc } from "../core/types.ts";

const MAX_CHARS = 480; // per file: enough to name what the code does, small enough not to bloat the snapshot
const MAX_HEADER_SCAN = 40;

/** "/** Foo. */", "// foo", "# foo", "-- foo", \"\"\"foo\"\"\" → the text. "" for anything that is not a comment line. */
const COMMENT = /^\s*(?:\/\*+|\*\/?|\/\/+!?|#+(?!!)|--|;;+|r?"""|r?'''|<!--)\s?/;

function clean(line: string): string {
  return line.replace(COMMENT, "").replace(/(\*\/|"""|'''|-->)\s*$/, "").trim();
}
const isComment = (line: string) => COMMENT.test(line) && !/^\s*#\s*(include|define|if|endif|pragma)\b/.test(line);

/** First sentence-ish line of the comment block starting at `i` (going down). */
function blockAt(lines: string[], i: number): string {
  const out: string[] = [];
  for (let j = i; j < lines.length && j < i + 4; j++) {
    const t = clean(lines[j]);
    if (!t && out.length) break;
    if (t) out.push(t);
    if (/(\*\/|"""|'''|-->)\s*$/.test(lines[j]) && j > i) break;
  }
  return out.join(" ");
}

/** Python docstring after a `def`/`class` line (the signature may wrap over several lines). */
function pyDoc(lines: string[], start: number): string {
  for (let j = start - 1; j < Math.min(lines.length, start + 8); j++) {
    if (!/:\s*(#.*)?$/.test(lines[j])) continue;
    const next = lines.slice(j + 1, j + 3).findIndex((l) => /^\s*[rRuU]?("""|''')/.test(l));
    return next < 0 ? "" : blockAt(lines, j + 1 + next);
  }
  return "";
}

/** Comment block directly above a declaration (JSDoc, rustdoc, godoc, `#` comments). */
function above(lines: string[], start: number): string {
  let j = start - 2;
  while (j >= 0 && /^\s*(@|#\[)/.test(lines[j])) j--; // skip decorators/attributes
  let top = j;
  while (top >= 0 && isComment(lines[top])) top--;
  return top < j ? blockAt(lines, top + 1) : "";
}

export function fileSummary(path: string, content: string, symbols: SymbolLoc[]): string {
  const lines = content.split("\n", 4000);
  const py = /\.pyi?$/.test(path);
  const parts: string[] = [];
  let i = 0;
  while (i < Math.min(lines.length, MAX_HEADER_SCAN) && (!lines[i].trim() || /^#!|^\s*(#|\/\/)\s*-\*-|^\s*(import|from|package|use|<\?php)\b/.test(lines[i]))) i++;
  if (i < MAX_HEADER_SCAN && (isComment(lines[i] ?? "") || (py && /^\s*[rR]?("""|''')/.test(lines[i] ?? "")))) parts.push(blockAt(lines, i));
  for (const s of symbols) {
    if (s.kind === "method" || parts.join(" ").length > MAX_CHARS) continue;
    const d = py ? pyDoc(lines, s.start) : above(lines, s.start);
    if (d) parts.push(d.slice(0, 120));
  }
  return parts.join(" ").replace(/\s+/g, " ").slice(0, MAX_CHARS);
}
