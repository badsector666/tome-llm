/** Ordered edit/replace/rename ops in one call. All-or-nothing: any failure restores every touched file. */

import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { editSymbol, replaceText, save } from "../edit/edit.ts";
import { fail } from "../edit/ack.ts";
import { resolveRef } from "../lane/choices.ts";
import { insertAfter, deleteSymbol } from "../edit/insert.ts";
import { renameSymbol } from "./rename.ts";
import { memberName, scanRefs } from "./refs.ts";
import type { EditResult } from "../edit/ack.ts";

export type Op = { force?: boolean; op: string; ref?: string; body?: string; expect?: string; path?: string; old?: string; new?: string; from?: string; to?: string };
const MAX_OPS = 50;
const s = (x: unknown) => (typeof x === "string" ? x : "");

function touched(root: string, o: Op): string[] {
  if (o.op === "edit" || o.op === "insert" || o.op === "delete") return [s(o.ref).slice(0, Math.max(0, s(o.ref).lastIndexOf(":")))];
  if (o.op === "replace") return [s(o.path)];
  return (scanRefs(root, memberName(s(o.from))) ?? []).map((f) => f.path);
}

function one(root: string, o: Op): EditResult {
  if (o.op === "edit") return editSymbol(root, resolveRef(root, s(o.ref)), s(o.body), s(o.expect) || undefined);
  if (o.op === "insert") return insertAfter(root, resolveRef(root, s(o.ref)), s(o.body));
  if (o.op === "delete") return deleteSymbol(root, resolveRef(root, s(o.ref)));
  if (o.op === "replace") return replaceText(root, s(o.path), s(o.old), s(o.new), o.force === true);
  if (o.op === "rename") return renameSymbol(root, s(o.from), s(o.to), true);
  return fail(`unknown op "${o.op}" (edit | insert | delete | replace | rename)`);
}

export function runBatch(root: string, ops: unknown): EditResult {
  if (!Array.isArray(ops) || !ops.length) return fail("ops must be a non-empty array");
  if (ops.length > MAX_OPS) return fail(`at most ${MAX_OPS} ops per batch`);
  const backup = new Map<string, string>();
  const acks: string[] = [];
  for (const [i, o] of (ops as Op[]).entries()) {
    for (const p of touched(root, o)) if (p && !backup.has(p) && existsSync(join(root, p))) backup.set(p, readFileSync(join(root, p), "utf8"));
    const r = one(root, o ?? ({} as Op));
    if (!r.ok) {
      for (const [p, t] of backup) save(join(root, p), t);
      return fail(`rolled back: op ${i + 1} (${s(o?.op)}) failed: ${r.text}; nothing changed`);
    }
    acks.push(r.text);
  }
  return { ok: true, text: acks.join("\n") };
}
