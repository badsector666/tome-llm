/** Handlers for tome_refs, tome_rename, tome_check, tome_batch. Writes refresh the snapshot. */

import { scanRefs, formatRefs } from "../../ops/refs.ts";
import { renameSymbol } from "../../ops/rename.ts";
import { runCheck } from "../../ops/check.ts";
import { runBatch } from "../../ops/batch.ts";
import { refresh } from "./handlers-lane.ts";

export const OPS_NAMES = new Set(["tome_refs", "tome_rename", "tome_check", "tome_batch"]);
const s = (x: unknown) => (typeof x === "string" ? x : "");

export async function handleOpsTool(name: string, a: Record<string, any>, root: string): Promise<any> {
  if (name === "tome_refs") {
    const files = scanRefs(root, s(a.name), a.all === true);
    return files ? { text: formatRefs(s(a.name), files) } : { error: "name must be an identifier and the index must exist" };
  }
  if (name === "tome_check") {
    const r = runCheck(root, s(a.script) || "test", typeof a.maxTokens === "number" ? a.maxTokens : undefined);
    return { ok: r.ok, text: r.text };
  }
  const r = name === "tome_rename" ? renameSymbol(root, s(a.from), s(a.to), a.apply === true, a.all === true) : runBatch(root, a.ops);
  if (name === "tome_rename" && r.ok && a.apply !== true) return { ok: true, ack: r.text };
  return refresh(root, r);
}
