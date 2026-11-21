/** Rename a symbol everywhere it is used as a whole word, in code (comments/strings/templates skipped unless `all`). Dry run by default; collision-guarded against live files; all-or-nothing writes. */

import { readFileSync } from "fs";
import { join } from "path";
import { save } from "../edit/edit.ts";
import { fail } from "../edit/ack.ts";
import { extractSymbolsFor } from "../extract/lang.ts";
import { IDENT, memberName, rewriteFile } from "./scan-file.ts";
import { scanRefs } from "./refs.ts";
import type { EditResult } from "../edit/ack.ts";

/** Definitions of `name` read from the live files (not the snapshot), so a batch sees its own earlier edits. */
function definedAt(root: string, name: string): string[] {
  return (scanRefs(root, name, true) ?? []).flatMap((f) => {
    const syms = extractSymbolsFor(f.path, readFileSync(join(root, f.path), "utf8"));
    return syms.filter((s) => memberName(s.name) === name).map((s) => `${f.path}:${s.start}`);
  });
}

export function renameSymbol(root: string, from: string, to: string, apply = false, all = false): EditResult {
  const old = memberName(from);
  if (!IDENT.test(old) || !IDENT.test(to)) return fail("names must be identifiers");
  if (old === to) return fail("old and new names are the same");
  if (!scanRefs(root, old)) return fail("not ready: run tome init");
  if (!definedAt(root, old).length) return fail(`${old} is not defined in the indexed files; use tome_replace`);
  const clash = definedAt(root, to)[0];
  if (clash) return fail(`collision: ${to} already defined at ${clash}`);
  const files = (scanRefs(root, old, all) ?? []).filter((f) => f.count);
  const uses = files.reduce((n, f) => n + f.count, 0);
  const seen = scanRefs(root, old) ?? [], skipped = seen.reduce((n, f) => n + f.skipped, 0), local = seen.reduce((n, f) => n + f.shadowed, 0);
  const where = `${uses} uses in ${files.length} files${skipped && !all ? `; ${skipped} in strings/comments/templates left alone` : ""}${local && !all ? `; ${local} in scopes with their own ${old} left alone` : ""}`;
  if (!apply) return { ok: true, text: `dry-run rename ${old}→${to}: ${where} (${files.slice(0, 6).map((f) => f.path).join(", ")}${files.length > 6 ? ", …" : ""}). Repeat with apply=true to write.` };
  const before = new Map<string, string>();
  try {
    for (const f of files) {
      const text = readFileSync(join(root, f.path), "utf8");
      before.set(f.path, text);
      save(join(root, f.path), rewriteFile(f.path, text, old, to, all));
    }
  } catch (e: any) {
    for (const [p, t] of before) save(join(root, p), t);
    return fail(`rolled back: ${e?.code ?? "write failed"}; nothing changed`);
  }
  return { ok: true, text: `ok rename ${old}→${to} ${where}` };
}
