/** Scope-aware declaration scanner over masked source: top level and type bodies are scanned, function bodies are skipped. Language rules are data (see specs). */

import type { SymbolLoc } from "../../core/types.ts";
import { joinPlace } from "./join.ts";
import { pruneIfdefs } from "./ifdef.ts";
import { header, matchBrace, balancedEnd, extraDeclarators, enumConstants, tailNames, tailEnd, type Pos, type Work } from "./header.ts";
import type { MaskCfg } from "./mask.ts";
import { maskWith } from "./mask.ts";

type Kind = SymbolLoc["kind"];
/** What a rule found. `open` = scan the braces that follow as a region with that context; `as` = owner name for that region. */
export type Hit = { needBody?: boolean; tail?: boolean; declarators?: boolean; paren?: boolean; name?: string; names?: string[]; kind?: Kind; owner?: string; open?: string; as?: string };
export type Rule = { re: RegExp; ctx?: string[]; make: (m: RegExpExecArray, line: string) => Hit | null };
export type Spec = {
  mask: MaskCfg;
  rules: Rule[];
  skip?: RegExp; // lines that are not declarations and not statements (annotations, access labels): skipped on their own
  cont?: RegExp; // next-line starts that continue a header (`where`, `throws`)
  ifdef?: boolean; // conditional-compilation languages: keep one branch when `#if` branches unbalance braces
  blank?: RegExp; // spans blanked (same length) before rules run: C attributes, annotations
  join?: boolean; // retry rules on this line joined with the next when no rule matches (`static final Type\n NAME = ...`)
  enumCtx?: string; // region context whose body begins with a comma-separated constant list
};

const MAX_SIG = 120;
const attr = (line: string) => /^\s*#!?\[/.test(line); // whole-line Rust/PHP attributes; other languages declare theirs in spec.skip

/** Kotlin `fun f() = ...`: extend the end past further blocks of one expression (`} catch {}`, `}.also {}`). */
const exprEnd = (m: string[], from: number, h: Pos, hi: number, work: Work): Pos | null => {
  const close = matchBrace(m, h.line, h.col, work);
  if (!close || !/\bfun\s/.test(m[from]) || !/\)\s*(?::[^=]*)?=/.test(m.slice(from, h.line + 1).join(" "))) return close;
  let end = close;
  for (;;) { const nx = header(m, end.line, end.col + 1, hi, undefined, work); if (!nx.brace) break;
    let between = ""; for (let n = end.line; n <= nx.line; n++) between += m[n].slice(n === end.line ? end.col + 1 : 0, n === nx.line ? nx.col : undefined) + " ";
    if (!/^\s*(?:[.?:+\-*/%&|^]|\b(?:catch|else|finally)\b)/.test(between)) break;
    const nc = matchBrace(m, nx.line, nx.col, work); if (!nc) break; end = nc; } return end;
};

export function scanDecls(path: string, content: string, spec: Spec): SymbolLoc[] {
  const raw = content.split("\n");
  const m = spec.ifdef ? pruneIfdefs(maskWith(content, spec.mask)) : maskWith(content, spec.mask);
  const work: Work = { left: Math.max(2_000_000, content.length * 16) };
  const out: SymbolLoc[] = [];
  const add = (name: string, kind: Kind, owner: string | null, from: number, end: number) => out.push({ path, name: owner ? `${owner}.${name}` : name, kind: owner && kind === "fn" ? "method" : kind, sig: raw[from].trim().replace(/\s+/g, " ").slice(0, MAX_SIG), start: from + 1, end: end + 1 });

  function region(lo: number, loCol: number, hi: number, hiCol: number, owner: string | null, ctx: string) {
    const text = (i: number) => {
      let s = i === hi ? m[i].slice(0, hiCol) : m[i]; if (spec.blank) s = s.replace(spec.blank, (x) => " ".repeat(x.length));
      return i === lo && loCol ? " ".repeat(Math.min(loCol, s.length)) + s.slice(loCol) : s;
    };
    let i = lo;
    if (spec.enumCtx === ctx) i = enumConstants(m, lo, loCol, hi, (n, line) => add(n, "const", owner, line, line));
    while (i <= hi) {
      const line = text(i);
      if (!line.trim()) { i++; continue; }
      if (spec.skip?.test(line) || attr(line)) { i = Math.max(i, balancedEnd(m, i, text)) + 1; continue; }
      const dead = new Set<Rule>(); // needBody rules that matched a bodiless statement: later rules get their turn (`typedef struct A B;`)
      const find = (l: string) => {
        for (const rule of spec.rules) {
          if (dead.has(rule) || (rule.ctx && !rule.ctx.includes(ctx))) continue;
          const r = rule.re.exec(l), hit = r && rule.make(r, l);
          if (hit) return { r: r!, hit, rule };
        }
        return null;
      };
      let found = find(line), from = i, hl = i; // name line / header-scan line (joined matches can spill)
      let col = found ? found.r[0].length : 0;
      let h: Pos & { brace: boolean } = { line: i, col: 0, brace: false };
      const state: { close: Pos | null } = { close: null };
      const place = () => {
        const hit = found!.hit, text0 = hl > i ? text(hl) : line;
        h = hit.paren ? { line: i, col: line.lastIndexOf("(", col), brace: true } : header(m, hl, "({".includes(text0[col - 1]) ? col - 1 : col, hi, spec.cont, work); // a `(` or `{` the rule consumed still counts
        state.close = h.brace ? (hit.paren ? matchBrace(m, h.line, h.col, work, "(", ")") : exprEnd(m, from, h, hi, work)) : null;
        if (h.brace && !state.close && hit.open) state.close = { line: hi, col: m[hi].length }; // braces split across #if branches: scan the body to the end of this region
      };
      if (found) {
        place();
        while (found && found.hit.needBody && !state.close) { dead.add(found.rule); found = find(line); col = found ? found.r[0].length : 0; if (found) place(); }
      }
      if (!found && spec.join && !/[;{}]\s*$/.test(line)) {
        let n = i + 1; while (n <= hi && !text(n).trim()) n++;
        const nxt = n <= hi ? text(n) : "";
        found = nxt ? find(line + " " + nxt.trimStart()) : null;
        if (found) {
          const j = joinPlace(line, nxt, found.r[0].length, found.hit.names?.[0] ?? found.hit.name ?? "");
          col = j.col; if (j.spills) { hl = n; from = j.nameOnFirst ? i : n; }
        }
        if (found) { place(); if (found.hit.needBody && !state.close) found = null; }
      }
      if (found) {
        const { hit } = found, hs = hl, last = state.close ? state.close.line : h.line;
        const names = hit.names ?? (hit.name ? [hit.name] : []);
        if (hit.kind) for (const n of names) add(n, hit.kind, hit.owner ?? owner, from, last);
        if (hit.declarators && hit.kind) for (const d of extraDeclarators(m, hs, col, h)) add(d.name, hit.kind, hit.owner ?? owner, d.line, d.line);
        if (state.close && hit.open) {
          const qual = hit.as === "" ? owner : hit.as ?? (hit.name ? (owner && !hit.owner ? `${owner}.${hit.name}` : hit.name) : owner);
          region(h.line, h.col + 1, state.close.line, state.close.col, qual, hit.open);
        }
        if (hit.tail && state.close) for (const t of tailNames(m, state.close, hi, work)) add(t, "type", owner, state.close.line, state.close.line);
        i = (hit.tail && state.close ? Math.max(last, tailEnd(m, state.close, hi, work)) : last) + 1;
        continue;
      }
      const sk = header(m, i, 0, hi, spec.cont, work), skClose = sk.brace ? matchBrace(m, sk.line, sk.col, work) : null;
      i = Math.max(i, skClose ? skClose.line : sk.line) + 1;
    }
  }

  region(0, 0, raw.length - 1, Number.MAX_SAFE_INTEGER, null, "top");
  return out;
}
