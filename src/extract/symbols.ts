/** Symbol + import extraction for JS/TS: scope-aware (module / class body / nested), zero-dep. */

import type { SymbolLoc } from "../core/types.ts";
import { maskSource } from "./mask.ts";
import { IMPORT_SIDE_EFFECT, IMPORT_FROM, REQUIRE_RE, ID, FN_START, FN_EXPR, ARROW_START, ARROW_BARE, ARROW_TAIL, CLASS_RE, TYPE_RE, CONST_RE, SETTER, MODS, MEMBER, MEMBER_ARROW, OBJ_OWNER, OBJ_METHOD, OBJ_PROP, OBJ_PROP_BARE, EXPORT_FN, EXPORT_CLASS } from "./patterns.ts";
import { readParams, findEnd, nextCode, workFor } from "./range.ts";

// Import clauses are bounded and cannot cross ; ( = or quotes, so no input can make the scan quadratic.
export function extractImports(content: string): string[] {
  const set = new Set<string>();
  for (const re of [IMPORT_SIDE_EFFECT, IMPORT_FROM, REQUIRE_RE]) {
    const r = new RegExp(re.source, "g");
    let m: RegExpExecArray | null;
    while ((m = r.exec(content))) if (m[1]) set.add(m[1]);
  }
  return [...set];
}

type Scope = { cls: string | null; obj: string | null; parens: number }; // parens are counted per block so a desync cannot leak outward

export function extractSymbols(path: string, content: string): SymbolLoc[] {
  const raw = content.split("\n"), masked = maskSource(content), work = workFor(content.length);
  const found = new Map<string, { sym: SymbolLoc; depth: number }[]>();
  const stack: Scope[] = [];
  const base: Scope = { cls: null, obj: null, parens: 0 };
  const cur = () => stack[stack.length - 1] ?? base;
  let pending: string | null = null; // class header seen, its body "{" not yet
  let pendingDepth = 0; // stack depth at the class header
  let angle = 0; // depth of <...> in a pending class header: braces in `extends Base<{ a: 1 }>` are not the body

  const add = (name: string, kind: SymbolLoc["kind"], sig: string, i: number, end: number) =>
    found.set(name, [...(found.get(name) ?? []), { sym: { path, name, kind, sig: sig.slice(0, 120), start: i + 1, end }, depth: stack.length }]);

  for (let i = 0; i < masked.length; i++) {
    const line = masked[i], top = cur();
    let m: RegExpExecArray | null;

    if (top?.cls != null) classMember(i, top.cls);
    else if (top?.obj != null) objectMember(i, top.obj);
    else declaration(i);

    for (let k = 0; k < line.length; k++) {
      const ch = line[k];
      if (ch === "(" || ch === "[") cur().parens++;
      else if (ch === ")" || ch === "]") cur().parens = Math.max(0, cur().parens - 1);
      else if (pending !== null && ch === "<") angle++;
      else if (pending !== null && ch === ">" && line[k - 1] !== "=") angle = Math.max(0, angle - 1);
      else if (ch === "{") {
        const body = pending !== null && angle === 0 && cur().parens === 0; // braces inside <...> or (...) are not the class body
        const owner = !body && stack.length === 0 ? OBJ_OWNER.exec(line.slice(Math.max(0, k - 120), k)) : null;
        const obj = owner ? owner[1] ?? owner[2] ?? owner[3] ?? "(object)" : null;
        stack.push({ cls: body ? pending : null, obj, parens: 0 });
        if (body) { pending = null; angle = 0; }
      }
      else if (ch === "}") stack.pop();
      else if (ch === ";" && stack.length === pendingDepth && angle === 0) pending = null; // a ";" inside <{ ... }> does not end the header
    }

    function declaration(n: number) {
      const l = masked[n];
      if ((m = FN_START.exec(l)) ?? (m = FN_EXPR.exec(l))) {
        const r = readParams(raw, masked, n, m.index + m[0].length - 1);
        if (r) { add(m[1], "fn", `function ${m[1]}(${r.params})`, n, findEnd(masked, r.endLine, r.rest, work)); return; }
      }
      if ((m = ARROW_START.exec(l))) {
        const r = readParams(raw, masked, n, m.index + m[0].length - 1);
        if (r && ARROW_TAIL.test(r.rest)) { add(m[1], "fn", `const ${m[1]} = (${r.params}) =>`, n, findEnd(masked, r.endLine, r.rest, work)); return; }
      }
      if ((m = ARROW_BARE.exec(l))) { add(m[1], "fn", `const ${m[1]} = (${m[2]}) =>`, n, findEnd(masked, n, undefined, work)); return; }
      if ((m = EXPORT_FN.exec(l))) {
        const r = m[2] ? null : readParams(raw, masked, n, m.index + m[0].length - 1);
        if ((r || m[2]) && (m[2] || ARROW_TAIL.test(r!.rest) || /^[^;]*\{/.test(r!.rest))) { add(m[1], "fn", `function ${m[1]}(${r ? r.params : m[2]})`, n, findEnd(masked, r ? r.endLine : n, r?.rest, work)); return; }
      }
      if ((m = EXPORT_CLASS.exec(l))) { pending = m[1]; pendingDepth = stack.length; add(m[1], "class", `class ${m[1]}`, n, findEnd(masked, n, undefined, work)); return; }
      if ((m = CLASS_RE.exec(l))) {
        pending = m[1] ?? "(class)"; pendingDepth = stack.length;
        if (m[1]) add(m[1], "class", `class ${m[1]}`, n, findEnd(masked, n, undefined, work));
        return;
      }
      if ((m = TYPE_RE.exec(l))) { add(m[1], "type", `type ${m[1]}`, n, findEnd(masked, n, undefined, work)); return; }
      if ((m = CONST_RE.exec(l))) add(m[1], "const", `const ${m[1]}`, n, findEnd(masked, n, undefined, work));
    }

    function classMember(n: number, cls: string) {
      const l = masked[n];
      if ((m = MEMBER.exec(l))) {
        const r = readParams(raw, masked, n, l.indexOf("(", m.index + m[0].length - 1));
        const body = r && (/^[^;]*\{/.test(r.rest) || /^[^;{]*;/.test(r.rest) || (/^[^;{]*$/.test(r.rest) && /^\s*\{/.test(nextCode(masked, r.endLine + 1) ?? "")));
        if (r && body) add(`${cls}.${SETTER.test(l) ? "set_" : ""}${m[1]}`, "method", `method ${m[1]}(${r.params})`, n, findEnd(masked, r.endLine, r.rest, work));
      } else if ((m = MEMBER_ARROW.exec(l))) {
        const col = l.indexOf(m[2], m.index + m[0].length - m[2].length);
        const r = m[2] === "(" ? readParams(raw, masked, n, col) : null;
        const rest = r ? r.rest : l.slice(col + m[2].length);
        if (ARROW_TAIL.test(rest)) add(`${cls}.${m[1]}`, "method", `method ${m[1]}(${r ? r.params : m[2]})`, n, findEnd(masked, r ? r.endLine : n, rest, work));
      }
    }

    function objectMember(n: number, owner: string) {
      const l = masked[n];
      if ((m = OBJ_METHOD.exec(l)) ?? (m = OBJ_PROP.exec(l)) ?? (m = OBJ_PROP_BARE.exec(l))) {
        const bare = OBJ_PROP_BARE.test(l), r = bare ? null : readParams(raw, masked, n, l.indexOf("(", m.index + m[0].length - 1));
        if (r || bare) add(`${owner}.${SETTER.test(l) ? "set_" : ""}${m[1]}`, "method", `method ${m[1]}(${r ? r.params : m[2]})`, n, findEnd(masked, r ? r.endLine : n, r?.rest, work));
      }
    }
  }
  const out: SymbolLoc[] = [];
  for (const list of found.values()) list.sort((a, b) => a.depth - b.depth || a.sym.start - b.sym.start).forEach((c, n) => out.push(n ? { ...c.sym, name: `${c.sym.name}#${n + 1}` } : c.sym));
  return out.sort((a, b) => a.start - b.start);
}
