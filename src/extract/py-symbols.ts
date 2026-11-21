/** Python symbols in one linear pass: module-level defs/classes/UPPER_CASE constants and class members; nested helpers skipped. */

import type { SymbolLoc } from "../core/types.ts";
import { maskPython } from "./py-mask.ts";
import { readParams } from "./range.ts";

const DEF = /^(async\s+)?def\s+([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)?\(/; // PEP 695: def f[T](...)
const CLASS = /^class\s+([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)?/;
const CHAIN = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)\s*/;
const CONST_NAME = /^[A-Z][A-Z0-9_]*$/;
const ANNOTATION = /^\s*(->[^:]*)?:/;

type Entry = { indent: number; kind: "def" | "class"; q: string; skip: boolean; sym?: SymbolLoc };

/** Width of leading whitespace, tabs to the next multiple of 8 (as Python does). */
function indentOf(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n++;
    else if (ch === "\t") n += 8 - (n % 8);
    else break;
  }
  return n;
}
const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

export function extractPySymbols(path: string, content: string): SymbolLoc[] {
  const { raw, masked, logical } = maskPython(content);
  const found = new Map<string, SymbolLoc>();
  const stack: Entry[] = [];
  let pending: string[] = []; // decorators waiting for their def/class
  let last = -1; // last line with content: where open blocks end when a dedent arrives

  const closeTo = (indent: number) => {
    while (stack.length && stack[stack.length - 1].indent >= indent) {
      const e = stack.pop()!;
      if (e.sym) e.sym.end = last + 1;
    }
  };

  /** Signature text after the name: "(params)" plus an optional "-> annotation", read across lines. */
  const header = (i: number, lead: number, matchLen: number, hasParen: boolean): { params: string; ann: string } => {
    if (!hasParen) return { params: "", ann: "" };
    const r = readParams(raw, masked, i, lead + matchLen - 1);
    if (!r) return { params: "...", ann: "" };
    const tail = raw[r.endLine].slice(masked[r.endLine].length - r.rest.length);
    const a = ANNOTATION.exec(r.rest);
    return { params: r.params, ann: a?.[1] ? " " + collapse(tail.slice(r.rest.indexOf("->"), tail.length).split(":")[0]) : "" };
  };

  const statement = (i: number, indent: number, text: string) => {
    const lead = masked[i].length - masked[i].trimStart().length;
    if (text.startsWith("@")) { pending.push(text); return; }
    const decorators = pending;
    pending = [];
    const top = stack[stack.length - 1];
    const skip = !!top && (top.skip || top.kind === "def"); // inside a function (or a class inside one): not API surface
    let m: RegExpExecArray | null;

    if ((m = DEF.exec(text))) {
      const q = top && top.kind === "class" ? `${top.q}.${m[2]}` : m[2];
      const h = header(i, lead, m[0].length, true);
      const sym: SymbolLoc = { path, name: q, kind: top?.kind === "class" ? "method" : "fn", sig: `${m[1] ? "async " : ""}def ${m[2]}(${h.params})${h.ann}`.slice(0, 120), start: i + 1, end: i + 1 };
      const setter = decorators.some((d) => /\.(setter|deleter)\b/.test(d)); // the getter is the informative one
      const record = !skip && !(setter && found.has(q));
      if (record) found.set(q, sym); // later definitions replace earlier ones, as at runtime
      stack.push({ indent, kind: "def", q, skip, sym: record ? sym : undefined });
    } else if ((m = CLASS.exec(text))) {
      const q = top && top.kind === "class" ? `${top.q}.${m[1]}` : m[1];
      const paren = text[m[0].length] === "(";
      const h = header(i, lead, m[0].length + 1, paren);
      const sym: SymbolLoc = { path, name: q, kind: "class", sig: `class ${m[1]}${paren ? `(${h.params})` : ""}`.slice(0, 120), start: i + 1, end: i + 1 };
      if (!skip) found.set(q, sym);
      stack.push({ indent, kind: "class", q, skip, sym: skip ? undefined : sym });
    } else if (!stack.length && CHAIN.test(text)) { // any assignment; only UPPER_CASE targets (anywhere in a chain) are recorded
      let e = i;
      while (e + 1 < raw.length && !logical[e + 1]) e++; // continuation lines of the same statement
      // chained targets (A = B = value) are all constants
      for (let rest = text, c: RegExpExecArray | null; (c = CHAIN.exec(rest)); rest = rest.slice(c[0].length)) {
        if (CONST_NAME.test(c[1])) found.set(c[1], { path, name: c[1], kind: "const", sig: `${c[1]} = …`, start: i + 1, end: e + 1 });
      }
    }
  };

  for (let i = 0; i < raw.length; i++) {
    if (!masked[i].trim()) continue; // blank, comment-only, or inside a string body: never changes structure
    if (logical[i]) {
      const indent = indentOf(raw[i]);
      closeTo(indent);
      statement(i, indent, masked[i].trim());
    }
    last = i;
  }
  closeTo(-1);
  return [...found.values()].sort((a, b) => a.start - b.start);
}
