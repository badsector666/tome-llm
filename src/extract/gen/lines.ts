/** Layout-driven declaration scanner for languages without a brace/keyword engine here (Zig, Elixir, Erlang, Haskell, OCaml, Julia, R, Perl, SQL, proto, Terraform, Objective-C): one regex per declaration shape, owners from indentation, ends from indentation or an `until` marker. */

import type { SymbolLoc } from "../../core/types.ts";
import { maskWith, type MaskCfg } from "./mask.ts";

type Kind = SymbolLoc["kind"];
export type LRule = { re: RegExp; kind: Kind; name?: number; owner?: number; within?: string; until?: RegExp; dedupe?: boolean; scope?: boolean; shallow?: boolean; fmt?: (m: RegExpExecArray, line: string, rest: string) => string };
export type LSpec = { mask: MaskCfg; rules: LRule[] };
type Scope = { indent: number; qual: string; label: string; until?: RegExp };

const indentOf = (s: string) => s.length - s.trimStart().length;

export function scanLines(path: string, content: string, spec: LSpec): SymbolLoc[] {
  const raw = content.split("\n");
  const m = maskWith(content, spec.mask);
  const out: SymbolLoc[] = [];
  const marks: (RegExp | undefined)[] = [];
  const stack: Scope[] = [];
  let lastNonBlank = 0;
  m.forEach((l, i) => { if (l.trim()) lastNonBlank = i; });
  for (let i = 0; i < m.length; i++) {
    const line = m[i];
    if (!line.trim()) continue;
    const ind = indentOf(line);
    while (stack.length && (stack[stack.length - 1].until ? stack[stack.length - 1].until!.test(line) : stack[stack.length - 1].indent >= ind)) stack.pop();
    for (const rule of spec.rules) {
      const top = stack[stack.length - 1];
      if (rule.within && top?.label !== rule.within) continue;
      if (rule.shallow && ind > (top ? top.indent + 2 : 0)) continue; // OCaml-style: only items directly inside the enclosing module
      const r = rule.re.exec(line);
      if (!r) continue;
      const name = rule.fmt ? rule.fmt(r, line, m.slice(i, i + 8).join(" ").split(/[{;]/)[0]) : r[rule.name ?? 1];
      if (!name) continue;
      const ownerName = rule.owner ? r[rule.owner]?.replace(/::/g, ".") : top?.qual;
      const qual = ownerName ? `${ownerName}.${name}` : name;
      if (rule.dedupe && out.length && out[out.length - 1].name === qual) break;
      out.push({ path, name: qual, kind: ownerName && rule.kind === "fn" ? "method" : rule.kind, sig: raw[i].trim().replace(/\s+/g, " ").slice(0, 120), start: i + 1, end: i + 1 });
      marks.push(rule.until);
      if (rule.kind === "class" || rule.scope) stack.push({ indent: ind, qual, label: rule.kind, until: rule.until });
      break;
    }
  }
  out.forEach((s, k) => {
    const i = s.start - 1;
    const ind = indentOf(m[i]);
    let end = i;
    for (let j = i; j <= lastNonBlank; j++) {
      const l = m[j];
      if (marks[k]) { end = j; if (marks[k]!.test(l)) break; continue; }
      if (j === i || !l.trim()) continue;
      if (indentOf(l) <= ind) { end = indentOf(l) === ind && /^\s*(?:end\b|[)\]}])/.test(l) ? j : end; break; }
      end = j;
    }
    s.end = Math.max(s.start, end + 1);
  });
  return out;
}
