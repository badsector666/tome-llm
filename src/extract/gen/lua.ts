/** Lua: function declarations (`function a.b:c`, `local function f`, `M.f = function`) found by tracking `function/if/for/while/do/repeat ... end/until` blocks, so end lines are exact. */

import type { SymbolLoc } from "../../core/types.ts";
import { maskWith, type MaskCfg } from "./mask.ts";

export const luaMask: MaskCfg = {
  line: ["--"],
  block: [["--[==[", "]==]"], ["--[=[", "]=]"], ["--[[", "]]"]],
  quotes: "\"'",
  multi: ["[==[", "[=[", "[["],
  multiClose: { "[==[": "]==]", "[=[": "]=]", "[[": "]]" },
};
const WORD = /\b(function|if|for|while|do|repeat|until|end)\b/g;

export function luaSymbols(path: string, content: string): SymbolLoc[] {
  const raw = content.split("\n");
  const m = maskWith(content, luaMask);
  const out: SymbolLoc[] = [];
  const stack: (SymbolLoc | null)[] = [];
  let loop = false; // `for ... do` / `while ... do`: that `do` belongs to the loop
  for (let i = 0; i < m.length; i++) {
    const line = m[i];
    for (const k of line.matchAll(WORD)) {
      const kw = k[1];
      const before = line.slice(0, k.index);
      if (/[.:]\s*$/.test(before)) continue; // field named like a keyword
      if (kw === "end" || kw === "until") { const f = stack.pop(); if (f) f.end = i + 1; }
      else if (kw === "for" || kw === "while") { stack.push(null); loop = true; }
      else if (kw === "do") { if (loop) loop = false; else stack.push(null); }
      else if (kw === "function") {
        let sym: SymbolLoc | null = null;
        if (!stack.length) {
          const decl = /^\s*(?:local\s+)?$/.test(before) ? /^\s*([A-Za-z_][\w.:]*)/.exec(line.slice(k.index! + 8)) : /(?:^|[\s,;{(])([A-Za-z_][\w.]*)\s*=\s*$/.exec(before);
          if (decl) {
            const parts = decl[1].split(/[.:]/);
            const name = parts.pop()!;
            const owner = parts.join(".");
            sym = { path, name: owner ? `${owner}.${name}` : name, kind: owner ? "method" : "fn", sig: raw[i].trim().replace(/\s+/g, " ").slice(0, 120), start: i + 1, end: i + 1 };
            out.push(sym);
          }
        }
        stack.push(sym);
      } else stack.push(null); // if, repeat
    }
    if (loop && !/\b(?:for|while)\b/.test(line) && !/[,=+\-*/<>~(]\s*$/.test(line)) loop = false;
  }
  return out;
}
