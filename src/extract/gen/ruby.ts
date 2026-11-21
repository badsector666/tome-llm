/** Ruby: classes/modules (A::B paths joined by "."), defs (also `def self.x`), constants; blocks are tracked by keyword so `end` lines are exact. Same surface as the Ripper oracle. */

import type { SymbolLoc } from "../../core/types.ts";
import { maskWith, type MaskCfg } from "./mask.ts";

export const rubyMask: MaskCfg = { line: ["#"], lineBlock: ["=begin", "=end"], quotes: "\"'`", regex: true, percent: true, heredoc: /<<[-~]?(['"`]?)([A-Za-z_]\w*)\1/ };

type Frame = { sym: SymbolLoc | null; qual: string | null; def: boolean };
const KEYWORD = /(?<![\w.:@$&])(class|module|def|if|unless|while|until|case|begin|for|do|end)(?![\w?!]|\s*:(?!:))/g;
const STMT_START = /(?:^\s*|[=(\[;,|&{<+*]\s*|\b(?:then|else|do|begin|ensure|rescue|and|or|not)\s+)$/;
const DEF_NAME = /^\s*(?:(?:self|[A-Z]\w*)\.)?([A-Za-z_]\w*[?!=]?|\[\]=?|<=>|===?|=~|!=|\*\*|[+\-*/%<>!~^&|]@?|<<|>>|<=|>=)\s*(\()?/;
const CONST = /^\s*([A-Z]\w*)\s*=(?![=~>])/;

export function rubySymbols(path: string, content: string): SymbolLoc[] {
  const raw = content.split("\n");
  const m = maskWith(content, rubyMask);
  const out: SymbolLoc[] = [];
  const stack: Frame[] = [];
  const inDef = () => stack.some((f) => f.def);
  const owner = () => [...stack].reverse().find((f) => f.qual)?.qual ?? null;
  const push = (sym: SymbolLoc | null, qual: string | null = null, def = false) => stack.push({ sym, qual, def });

  const record = (name: string, kind: SymbolLoc["kind"], i: number): SymbolLoc => {
    const own = owner();
    const sym: SymbolLoc = { path, name: own ? `${own}.${name}` : name, kind: own && kind === "fn" ? "method" : kind, sig: raw[i].trim().replace(/\s+/g, " ").slice(0, 120), start: i + 1, end: i + 1 };
    out.push(sym);
    return sym;
  };

  let loop = false; // `while x ||\n y do` / `for x in y do`: that `do` belongs to the loop, even on a later line
  for (let i = 0; i < m.length; i++) {
    const line = m[i];
    if (raw[i] === "__END__") break;
    if (!inDef()) { const c = CONST.exec(line); if (c && stack.every((f) => f.qual || !f.sym)) record(c[1], "const", i); }
    for (const k of line.matchAll(KEYWORD)) {
      const kw = k[1];
      const before = line.slice(0, k.index);
      const after = line.slice(k.index! + kw.length);
      if (kw === "end") { const f = stack.pop(); if (f?.sym) f.sym.end = i + 1; continue; }
      if (kw === "class" || kw === "module") {
        const mm = /^\s+(?:<<\s*\w+|(?:::)?([A-Z][\w:]*))/.exec(after);
        if (!mm || !mm[1]) { push(null); continue; } // `class << self`
        if (inDef()) { push(null); continue; }
        const own = owner();
        const nm = mm[1].replace(/::/g, ".");
        push(record(nm, "class", i), own ? `${own}.${nm}` : nm);
      } else if (kw === "def") {
        const mm = DEF_NAME.exec(after);
        const endless = mm && (() => { let rest = after.slice(mm[0].length - (mm[2] ? 1 : 0)); if (mm[2]) { let d = 0, j = 0; for (; j < rest.length; j++) { d += rest[j] === "(" ? 1 : rest[j] === ")" ? -1 : 0; if (d === 0) break; } rest = rest.slice(j + 1); } return /^\s*=(?![=~>])/.test(rest); })();
        if (inDef() || !mm) { if (!endless) push(null, null, true); continue; }
        const sym = record(mm[1], "fn", i);
        if (!endless) push(sym, null, true);
      } else if (kw === "do") { if (loop) loop = false; else push(null); }
      else if (kw === "while" || kw === "until" || kw === "for") { if (STMT_START.test(before)) { push(null); loop = true; } }
      else if (kw === "if" || kw === "unless") { if (STMT_START.test(before)) push(null); }
      else push(null); // case, begin
    }
    if (!/[|&,\\+*/=-]\s*$/.test(line)) loop = false;
  }
  return out;
}
