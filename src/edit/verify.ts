/** Optional verification: run a project check after an edit and roll back if the edit made it fail. If the check already failed before the edit, the edit is kept and says so. */

import { readFileSync } from "fs";
import { confine } from "../core/confine.ts";
import { runCheck } from "../ops/check.ts";
import { fail } from "./ack.ts";
import { save } from "./edit.ts";
import type { EditResult } from "./ack.ts";

export function withVerify(root: string, path: string, run: () => EditResult, script = "typecheck"): EditResult {
  const c = confine(root, path);
  if (!c.ok) return run();
  const before = readFileSync(c.abs, "utf8");
  const r = run();
  if (!r.ok) return r;
  const v = runCheck(root, script, 200);
  if (v.ok) return { ...r, text: `${r.text} verified:${script}` };
  if (/^(no "|script must)/.test(v.text) || v.text.includes("could not run")) return { ...r, text: `${r.text} (verify skipped: ${v.text.split("\n")[0]})` };
  const after = readFileSync(c.abs, "utf8");
  save(c.abs, before);
  if (!runCheck(root, script, 50).ok) { save(c.abs, after); return { ...r, text: `${r.text} (verify skipped: ${script} already failed before this edit)` }; }
  return fail(`rolled back: ${script} fails after this edit:\n${v.text}`, path);
}
