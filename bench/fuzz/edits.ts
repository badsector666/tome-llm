/** Fuzz edit, insert, delete and replace. Contract: a rejected call writes nothing; an accepted one keeps bracket balance, touches only its file, and an identity edit changes nothing. */

import { editSymbol, replaceText } from "../../src/edit/edit.ts";
import { insertAfter, deleteSymbol } from "../../src/edit/insert.ts";
import { sameBalance } from "../../src/edit/balance.ts";
import { KINDS, mutate } from "./mutate.ts";
import { syntaxErrors } from "./oracle.ts";
import { bad, changed, count, pickSymbol, read, snap } from "./ctx.ts";
import type { Ctx } from "./ctx.ts";

const firstDiff = (a: string, b: string) => { const x = a.split("\n"), y = b.split("\n"); const i = y.findIndex((l, k) => l !== x[k]); return `L${i + 1} ${JSON.stringify(x[i] ?? "")} → ${JSON.stringify(y[i] ?? "")}`; };

function judge(c: Ctx, op: string, ok: boolean, before: Map<string, string>, path: string, kind?: string) {
  count(c, op, ok);
  const diff = changed(c, before);
  if (!ok && diff.length) return bad(c, op, `rejected but wrote ${diff.join(",")}`);
  if (!ok) return;
  if ([...c.dirty].some((p) => p !== path)) bad(c, op, `touched other files: ${[...c.dirty].join(",")}`);
  const b = before.get(path)!, a = read(c, path);
  if (a !== b && !sameBalance(path, b, a)) bad(c, op, `accepted with changed bracket balance in ${path}`);
  if (/\r/.test(a) !== /\r/.test(b)) bad(c, op, `line endings changed in ${path}`);
  const e0 = syntaxErrors(path, b), e1 = syntaxErrors(path, a);
  const rep = c.rep;
  if (kind && e0 !== null && e1 !== null) { const t = (c.rep.invalid[kind] ??= { accepted: 0, invalid: 0 }); t.accepted++; if (e1 > e0) { t.invalid++; if (rep.samples.length < 40) rep.samples.push(`${kind} ${path}: ${firstDiff(b, a)}`); } }
}

export function fuzzEdit(c: Ctx) {
  const p = pickSymbol(c); if (!p) return;
  const lines = p.text.split("\n"), body = lines.slice(p.sym.start - 1, p.sym.end).join("\n");
  const kind = c.r.pick([...KINDS]), before = snap(c, [p.path]);
  const res = editSymbol(c.root, `${p.path}:${p.sym.name}`, mutate(body, kind, c.r));
  judge(c, "edit", res.ok, before, p.path, kind);
  if (kind === "none" && res.ok && changed(c, before).length) bad(c, "edit", `identity edit changed ${p.path}`);
  if (kind === "none" && !res.ok && !/ambiguous|not-found/.test(res.text)) bad(c, "edit", `identity edit refused: ${res.text}`);
}

export function fuzzInsert(c: Ctx) {
  const p = pickSymbol(c); if (!p) return;
  const ext = p.path.split(".").pop(), n = c.r.int(1e6);
  const snip = ({ py: `def fz${n}(a):\n    return a`, go: `func fz${n}(a int) int {\n\treturn a\n}`, java: `static int fz${n}(int a) {\n  return a;\n}`, rb: `def fz${n}(a)\n  a\nend` } as any)[ext!] ?? `export function fz${n}(a: number) {\n  return a;\n}`;
  const kind = c.r.pick([...KINDS]), before = snap(c, [p.path]);
  const res = insertAfter(c.root, `${p.path}:${p.sym.name}`, mutate(snip, kind, c.r));
  judge(c, "insert", res.ok, before, p.path, `insert:${kind}`);
}

export function fuzzDelete(c: Ctx) {
  const p = pickSymbol(c); if (!p) return;
  const before = snap(c, [p.path]);
  judge(c, "delete", deleteSymbol(c.root, `${p.path}:${p.sym.name}`, c.r.next() < 0.3).ok, before, p.path);
}

export function fuzzReplace(c: Ctx) {
  const path = c.r.pick(c.files), text = c.orig.get(path)!, lines = text.split("\n").filter((l) => l.trim().length > 12);
  if (!lines.length) return;
  const old = c.r.pick(lines).trim(), kind = c.r.pick([...KINDS]), before = snap(c, [path]), repl = mutate(old, kind, c.r);
  const res = replaceText(c.root, path, old, repl);
  judge(c, "replace", res.ok, before, path);
  const at = text.indexOf(old);
  if (res.ok && read(c, path) !== text.slice(0, at) + repl + text.slice(at + old.length)) bad(c, "replace", `result differs from exact splice in ${path}`);
}
