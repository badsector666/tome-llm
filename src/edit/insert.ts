/** Add a new symbol after an existing one, or delete one. Same guards as edit: structure and brackets must stay sound; deleting something still in use is refused. */

import { extractSymbolsFor } from "../extract/lang.ts";
import { scanRefs, memberName } from "../ops/refs.ts";
import { ack, fail, hashText } from "./ack.ts";
import { refuse } from "./guard.ts";
import { locate, isFail } from "./locate.ts";
import { save } from "./edit.ts";
import type { EditResult } from "./ack.ts";

export function insertAfter(root: string, ref: string, body: string): EditResult {
  const at = locate(root, ref);
  if (isFail(at)) return at;
  if (!body.trim()) return fail("empty body refused", at.path);
  const add = ["", ...body.replace(/\r?\n$/, "").split(/\r?\n/)];
  const out = [...at.lines.slice(0, at.t.end), ...add, ...at.lines.slice(at.t.end)].join("\n");
  const known = new Set(at.syms.map((s) => `${s.name}@${s.kind}`));
  const fresh = extractSymbolsFor(at.path, out).filter((s) => !known.has(`${s.name}@${s.kind}`));
  if (!fresh.length) return fail("rolled back: the new code declares no new symbol; nothing written", at.path);
  const why = refuse(at.path, at.content, out);
  if (why) return fail(`rolled back: ${why}; nothing written`, at.path);
  save(at.abs, out.split("\n").join(at.eol));
  return ack("insert", at.path, fresh[0].name, [at.t.end, at.t.end], [fresh[0].start, fresh[0].end], add.length - 1, 0, hashText(add.slice(1).join("\n")));
}

export function deleteSymbol(root: string, ref: string, force = false): EditResult {
  const at = locate(root, ref);
  if (isFail(at)) return at;
  const { t, path } = at;
  const uses = (scanRefs(root, memberName(t.name)) ?? []).flatMap((f) => f.lines.filter((l) => f.path !== path || l < t.start || l > t.end).map((l) => `${f.path}:${l}`));
  if (uses.length && !force) return fail(`still used at ${uses.slice(0, 5).join(" ")}${uses.length > 5 ? " …" : ""}; change those first, or pass force`, path);
  const blank = at.lines[t.end]?.trim() === "" ? 1 : 0;
  const out = [...at.lines.slice(0, t.start - 1), ...at.lines.slice(t.end + blank)].join("\n");
  const why = refuse(path, at.content, out);
  if (why) return fail(`rolled back: deleting it ${why}; nothing written`, path);
  save(at.abs, out.split("\n").join(at.eol));
  const n = t.end - t.start + 1 + blank;
  return ack("delete", path, t.name, [t.start, t.end], [t.start, t.start], 0, n, hashText(at.lines.slice(t.start - 1, t.end).join("\n")));
}
