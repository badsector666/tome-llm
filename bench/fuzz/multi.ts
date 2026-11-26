/** Fuzz rename (dry run, apply, reverse), batch (all-or-nothing) and the hook (never throws, only exit 0 or 2). */

import { renameSymbol } from "../../src/ops/rename.ts";
import { runBatch } from "../../src/ops/batch.ts";
import { runPretool } from "../../src/hooks/pretool.ts";
import { bad, changed, count, pickSymbol, restore, snap } from "./ctx.ts";
import type { Ctx } from "./ctx.ts";

const bare = (n: string) => n.slice(n.lastIndexOf(".") + 1);

export function fuzzRename(c: Ctx, i: number) {
  const p = pickSymbol(c); if (!p || bare(p.sym.name).length < 4) return;
  const old = bare(p.sym.name), fresh = `zq${i}x`, before = snap(c);
  renameSymbol(c.root, old, fresh, false);
  if (changed(c, before).length) return bad(c, "rename", `dry run wrote ${changed(c, before).join(",")}`);
  const fwd = renameSymbol(c.root, old, fresh, true);
  count(c, "rename", fwd.ok);
  if (!fwd.ok) { if (changed(c, before).length) bad(c, "rename", `refused (${fwd.text}) but wrote files`); return; }
  const back = renameSymbol(c.root, fresh, old, true);
  const left = changed(c, before);
  if (left.length) bad(c, "rename", `rename ${old}→${fresh}→${back.ok ? old : "(failed reverse)"} did not restore ${left.join(",")}`);
  restore(c);
}

export function fuzzBatch(c: Ctx) {
  const p = pickSymbol(c); if (!p) return;
  const lines = p.text.split("\n").filter((l) => l.trim().length > 12 && p.text.split(l.trim()).length === 2), before = snap(c, [p.path]);
  if (!lines.length) return;
  const good = { op: "replace", path: p.path, old: c.r.pick(lines).trim(), new: "" }; good.new = good.old;
  const failing = c.r.pick([{ op: "replace", path: p.path, old: "zzz-never-present-zzz", new: "x" }, { op: "edit", ref: `${p.path}:noSuchSymbol`, body: "x" }, { op: "wat" }]);
  if (c.r.next() < 0.3) { const ok = runBatch(c.root, [good, good]); count(c, "batch", ok.ok); if (!ok.ok) bad(c, "batch", `identity batch refused: ${ok.text}`); if (changed(c, before).length) bad(c, "batch", "identity batch changed files"); return; }
  const ops = [good, good, good]; ops.splice(c.r.int(4), 0, failing as any);
  const res = runBatch(c.root, ops);
  count(c, "batch", res.ok);
  if (res.ok) bad(c, "batch", "batch with a failing op reported success");
  if (changed(c, before).length) bad(c, "batch", `failed batch left changes in ${changed(c, before).join(",")}`);
}

export function fuzzHook(c: Ctx) {
  const junk = [null, 1, "x", [], {}, { tool_name: "Write" }, { tool_name: "Read", tool_input: { file_path: 5 } }, { tool_name: "Read", cwd: c.root, tool_input: { file_path: c.files[0] } }, { tool_name: "Write", cwd: "/nonexistent", tool_input: { file_path: "../../etc/passwd" } }];
  const log = console.error; console.error = () => {};
  try {
    for (const j of [c.r.pick(junk), "{broken", ""]) { const code = runPretool(typeof j === "string" ? j : JSON.stringify(j)); if (code !== 0 && code !== 2) bad(c, "hook", `exit code ${code}`); count(c, "hook", code === 0); }
  } catch (e: any) { bad(c, "hook", `threw: ${e.message}`); } finally { console.error = log; }
}
