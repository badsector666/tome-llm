/** Python lexical mask: comments and string contents become spaces (columns preserved); also marks statement starts. */

export type PyMask = {
  raw: string[]; // lines with any trailing \r removed
  masked: string[]; // comments/strings blanked; quotes kept
  logical: boolean[]; // line i starts a new logical statement (not inside brackets, a triple string, or after a "\")
};

const OPEN = new Set([..."([{"]);
const CLOSE = new Set([..."}])"]);
const HEADER_AT_COL0 = /^(?:async\s+def|def|class)\s/;

export function maskPython(content: string): PyMask {
  const raw = content.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));
  const masked: string[] = [];
  const logical: boolean[] = [];
  let triple: string | null = null; // the open ''' or """
  let depth = 0;
  let backslash = false;
  let single: string | null = null; // a "..." or '...' string continued onto the next line by a trailing backslash

  for (const line of raw) {
    if (depth > 0 && HEADER_AT_COL0.test(line) && triple === null) depth = 0; // unbalanced bracket: recover at the next def/class
    logical.push(depth === 0 && !backslash && triple === null && single === null);
    const out: string[] = [];
    let i = 0;
    if (single) { // continue the string from the previous line
      let j = 0;
      while (j < line.length && line[j] !== single) j += line[j] === "\\" ? 2 : 1;
      if (j < line.length) { out.push(" ".repeat(j) + single); i = j + 1; single = null; }
      else { out.push(" ".repeat(line.length)); i = line.length; if (j === line.length) single = null; } // j > length: continues again
    }
    while (i < line.length) {
      const ch = line[i];
      if (triple) {
        if (ch === "\\") { out.push("  "); i += 2; continue; }
        if (line.startsWith(triple, i)) { out.push(triple); i += 3; triple = null; continue; }
        out.push(" "); i++;
        continue;
      }
      if (ch === "#") { out.push(" ".repeat(line.length - i)); break; }
      if (ch === '"' || ch === "'") {
        const t = ch.repeat(3);
        if (line.startsWith(t, i)) { triple = t; out.push(t); i += 3; continue; }
        let j = i + 1;
        while (j < line.length && line[j] !== ch) j += line[j] === "\\" ? 2 : 1;
        if (j < line.length) { out.push(ch + " ".repeat(j - i - 1) + ch); i = j + 1; continue; }
        out.push(ch + " ".repeat(line.length - i - 1));
        if (j > line.length) single = ch; // a trailing backslash: the string continues on the next line
        break; // otherwise unterminated: blank to end of line
      }
      if (OPEN.has(ch)) depth++;
      else if (CLOSE.has(ch)) depth = Math.max(0, depth - 1);
      out.push(ch);
      i++;
    }
    const m = out.join("").slice(0, line.length).padEnd(line.length, " ");
    masked.push(m);
    backslash = triple === null && m.trimEnd().endsWith("\\");
  }
  return { raw, masked, logical };
}
