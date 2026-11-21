/** Column-preserving mask: comments, string/template/regex contents become spaces so structure scans ignore them. */

/** A "/" starts a regex literal (not division) after one of these characters, at line start, or after these keywords. */
const REGEX_AFTER = new Set([..."(,=:[!&|?{};+-*%<>~^"]);
const REGEX_KEYWORDS = new Set(["return", "typeof", "case", "void", "delete", "in", "of", "yield", "await"]);
const IDENT = /[\w$]/;

const REGEX_MAX_LEN = 2000; // longer "regex literals" are not real; bounding keeps one line linear
const REGEX_MAX_MISSES = 32; // after this many failed attempts on a line, stop trying (a minified line of slashes)

/** Index of the "/" closing the regex literal that opens at `i`, or -1 if it does not close within the bound. */
function regexEnd(line: string, i: number): number {
  let inClass = false;
  const stop = Math.min(line.length, i + REGEX_MAX_LEN);
  for (let j = i + 1; j < stop; j++) {
    const c = line[j];
    if (c === "\\") j++;
    else if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) return j;
  }
  return -1;
}

export function maskSource(content: string): string[] {
  const out: string[] = [];
  let inBlock = false; // inside /* ... */
  let inTemplate = false; // inside `...` (may span lines)

  for (const line of content.split("\n")) {
    const res: string[] = [];
    let i = 0;
    let prev = ""; // last non-space code character on this line
    let word = ""; // trailing identifier when prev is an identifier character
    let inIdent = false;
    let misses = 0;
    while (i < line.length) {
      const ch = line[i];
      const two = line.slice(i, i + 2);
      if (inBlock) {
        if (two === "*/") { inBlock = false; res.push("  "); i += 2; } else { res.push(" "); i++; }
        continue;
      }
      if (inTemplate) {
        if (ch === "\\") { res.push("  "); i += 2; }
        else if (ch === "`") { inTemplate = false; res.push("`"); i++; }
        else { res.push(" "); i++; }
        continue;
      }
      if (two === "//") { res.push(" ".repeat(line.length - i)); break; }
      if (two === "/*") { inBlock = true; res.push("  "); i += 2; continue; }
      if (ch === "`") { inTemplate = true; res.push("`"); prev = "`"; word = ""; i++; continue; }
      if (ch === "/" && misses < REGEX_MAX_MISSES && (prev === "" || REGEX_AFTER.has(prev) || (IDENT.test(prev) && REGEX_KEYWORDS.has(word)))) {
        const j = regexEnd(line, i);
        if (j > i) { res.push("/" + " ".repeat(j - i - 1) + "/"); i = j + 1; prev = "/"; word = ""; continue; }
        misses++;
      }
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        while (j < line.length && line[j] !== ch) j += line[j] === "\\" ? 2 : 1;
        if (j < line.length) { res.push(ch + " ".repeat(j - i - 1) + ch); i = j + 1; prev = ch; word = ""; continue; }
        // unterminated on this line (e.g. a quote inside a regex literal): keep as a plain character
      }
      if (/\s/.test(ch)) inIdent = false;
      else if (IDENT.test(ch)) { word = inIdent ? word + ch : ch; inIdent = true; prev = ch; }
      else { prev = ch; word = ""; inIdent = false; }
      res.push(ch);
      i++;
    }
    out.push(res.join("").slice(0, line.length).padEnd(line.length, " "));
  }
  return out;
}
