/** Guarded edits: replace one symbol body (hash-checked) or one unique string. Bad edits are rolled back, never written. */

import { readFileSync, statSync, chmodSync } from "fs";
import { confine } from "../core/confine.ts";
import { extractSymbolsFor, isCode } from "../extract/lang.ts";
import { writeAtomic } from "../snapshot/fsutil.ts";
import { ack, fail, hashText } from "./ack.ts";
import { refuse } from "./guard.ts";
import { locate, isFail } from "./locate.ts";
import type { EditResult } from "./ack.ts";

export function save(abs: string, text: string): void {
  const mode = statSync(abs).mode & 0o777;
  writeAtomic(abs, text);
  chmodSync(abs, mode);
}

/** ref = "path:symbol" (methods: "path:Class.method"). `expect` = the h: value from tome_slice; a mismatch means the code moved on. */
export function editSymbol(root: string, ref: string, body: string, expect?: string): EditResult {
  const at = locate(root, ref);
  if (isFail(at)) return at;
  const path = at.path, name = ref.slice(ref.lastIndexOf(":") + 1);
  if (!body.trim()) return fail("empty body refused; to remove code use tome_delete", path);
  const { t, lines, content, eol } = at;
  const old = lines.slice(t.start - 1, t.end);
  const was = hashText(old.join("\n"));
  if (expect && expect.replace(/^h:/, "") !== was) return fail(`stale: ${name} changed since read (now h:${was}); slice it again`, path);
  const next = body.replace(/\r?\n$/, "").split(/\r?\n/);
  const out = [...lines.slice(0, t.start - 1), ...next, ...lines.slice(t.end)].join("\n");
  const after = extractSymbolsFor(path, out).filter((s) => s.name === t.name);
  if (after.length !== 1) return fail(`rolled back: edit breaks the structure of ${name} (declaration missing or duplicated); nothing written`, path);
  const why = refuse(path, content, out);
  if (why) return fail(`rolled back: ${why}; nothing written`, path);
  save(at.abs, out.split("\n").join(eol));
  return ack("edit", path, t.name, [t.start, t.end], [after[0].start, after[0].end], Math.max(0, next.length - old.length), Math.max(0, old.length - next.length), hashText(next.join("\n")));
}

/** Replace `old` with `repl` only when `old` occurs exactly once: no line numbers, no whole-file output. */
export function replaceText(root: string, path: string, old: string, repl: string, force = false): EditResult {
  const c = confine(root, path);
  if (!c.ok) return fail(c.error, path);
  if (!old) return fail("old text is empty", path);
  const content = readFileSync(c.abs, "utf8");
  const n = content.split(old).length - 1;
  if (n === 0) return fail("old text not found; copy it exactly from tome_slice", path);
  if (n > 1) return fail(`old text occurs ${n} times; add surrounding lines to make it unique`, path);
  const at = content.indexOf(old);
  const line = content.slice(0, at).split("\n").length;
  const span = old.split("\n").length, now = repl.split("\n").length;
  const out = content.slice(0, at) + repl + content.slice(at + old.length);
  const why = force || !isCode(path) ? null : refuse(path, content, out);
  if (why) return fail(`rolled back: ${why}; replace whole balanced pieces, use tome_edit for a symbol, or pass force`, path);
  save(c.abs, out);
  return ack("replace", path, undefined, [line, line + span - 1], [line, line + now - 1], Math.max(0, now - span), Math.max(0, span - now), hashText(repl));
}
