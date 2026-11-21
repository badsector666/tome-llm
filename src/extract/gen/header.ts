/** Position scans over masked source: where a declaration header ends, and where a `{` closes. All bounded by a per-file work allowance. */

export type Work = { left: number };
export type Pos = { line: number; col: number };

const CONT_END = /(?:[,+\-*/%&|^?:=<>.\\]|=>|\b(?:new|return|throw|instanceof|extends|implements))\s*$/; // statement continues on the next line
const CONT_START = /^\s*(?:[{.?:|&+\-*/%=,]|\?\?)/;
const MAX_LINES = 4000;

const nextCode = (m: string[], from: number, hi: number): string | null => {
  for (let i = from; i <= hi; i++) if (m[i].trim()) return m[i];
  return null;
};

/** End of the header that starts at (i, col): the first `{` or `;` outside ( ) [ ], else the end of the statement. */
export function header(m: string[], i: number, col: number, hi: number, cont: RegExp | undefined, work: Work, depth0 = 0): Pos & { brace: boolean } {
  let depth = depth0; // parens the rule already consumed (`function f(`)
  for (let n = i; n <= Math.min(hi, i + MAX_LINES); n++) {
    const code = m[n];
    if ((work.left -= code.length + 1) < 0) break;
    for (let k = n === i ? col : 0; k < code.length; k++) {
      const ch = code[k];
      if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
      else if (ch === "{" && depth === 0) return { line: n, col: k, brace: true };
      else if (ch === ";" && depth === 0) return { line: n, col: k, brace: false };
    }
    if (!code.trim() || depth > 0 || CONT_END.test(code) || cont?.test(code)) continue; // a `where` line is itself a continuation
    const next = nextCode(m, n + 1, hi);
    if (next === null || !(CONT_START.test(next) || cont?.test(next))) return { line: n, col: code.length, brace: false };
  }
  return { line: i, col: m[i].length, brace: false };
}

/** The `}` (or `shut`) matching the `{` (or `open`) at (i, col), or null when it does not close within the file/allowance. */
export function matchBrace(m: string[], i: number, col: number, work: Work, open = "{", shut = "}"): Pos | null {
  let depth = 0;
  for (let n = i; n < m.length; n++) {
    const code = m[n];
    if ((work.left -= code.length + 1) < 0) return null;
    for (let k = n === i ? col : 0; k < code.length; k++) {
      if (code[k] === open) depth++;
      else if (code[k] === shut && --depth === 0) return { line: n, col: k };
    }
  }
  return null;
}

/** Last line of a bracketed attribute/annotation that opens on line i (`#[derive(\n A,\n)]`). */
export function balancedEnd(m: string[], i: number, line: (n: number) => string = (n) => m[n]): number {
  let depth = 0;
  for (let n = i; n < Math.min(m.length, i + 40); n++) {
    for (const ch of line(n)) depth += "([{".includes(ch) ? 1 : ")]}".includes(ch) ? -1 : 0;
    if (depth <= 0) return n;
  }
  return i;
}

/** Names of the 2nd, 3rd... declarators in `int A = 1,\n B = 2;` (text from (i, col) to the header end), each with its own line. */
export function extraDeclarators(m: string[], i: number, col: number, end: Pos): { name: string; line: number }[] {
  const out: { name: string; line: number }[] = [];
  let depth = 0;
  let want = false;
  for (let n = i; n <= end.line; n++) {
    const code = n === end.line ? m[n].slice(0, end.col) : m[n];
    for (let k = n === i ? col : 0; k < code.length; k++) {
      const ch = code[k];
      if ("([{".includes(ch)) depth++;
      else if (")]}".includes(ch)) depth--;
      else if (ch === "," && depth === 0) want = true;
      else if (want && /[A-Za-z_$]/.test(ch)) {
        const name = /^[\w$]+/.exec(code.slice(k))![0];
        out.push({ name, line: n });
        want = false;
        k += name.length - 1;
      }
    }
  }
  return out;
}

/** Java/Kotlin enum bodies start with `A, B(1), C { ... };`: report each constant name; returns the line where members begin. */
export function enumConstants(m: string[], lo: number, loCol: number, hi: number, report: (name: string, line: number) => void): number {
  let depth = 0;
  let want = true; // next identifier is a constant name
  for (let n = lo; n <= hi; n++) {
    const code = n === lo ? m[n].slice(loCol) : m[n];
    for (let k = 0; k < code.length; k++) {
      const ch = code[k];
      if ("([{".includes(ch)) depth++;
      else if (")]}".includes(ch)) depth--;
      else if (ch === ";" && depth === 0) return n + 1;
      else if (ch === "," && depth === 0) want = true;
      else if (depth === 0 && want && /[A-Za-z_$]/.test(ch) && !/[\w$]/.test(code[k - 1] ?? " ")) {
        const name = /^[\w$]+/.exec(code.slice(k))![0];
        report(name, n);
        want = false;
        k += name.length - 1;
      }
    }
  }
  return hi + 1;
}

/** Where a `typedef struct {...} A, *B;` statement ends (the `;` after the closing brace); the close position itself otherwise. */
export function tailEnd(m: string[], close: Pos, hi: number, work: Work): number {
  const h = header(m, close.line, close.col + 1, hi, undefined, work);
  return h.line;
}
/** Declarator names after a closing brace: `} Foo_t, *FooPtr;` → Foo_t, FooPtr. */
export function tailNames(m: string[], close: Pos, hi: number, work: Work): string[] {
  const end = header(m, close.line, close.col + 1, hi, undefined, work);
  let text = "";
  for (let n = close.line; n <= end.line; n++) text += " " + m[n].slice(n === close.line ? close.col + 1 : 0, n === end.line ? end.col : undefined);
  return text.split(",").map((p) => /([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*$/.exec(p.replace(/\)\s*\(.*$/, ""))?.[1] ?? "").filter((n) => n && n !== "const");
}
