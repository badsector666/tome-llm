/** Handlers for tome_task, tome_edit, tome_replace. Edits refresh the snapshot so the next read is current. */

import { detect } from "../../snapshot/detect.ts";
import { update } from "../../snapshot/update.ts";
import { runTask } from "../../lane/task.ts";
import { resolveRef } from "../../lane/choices.ts";
import { editSymbol, replaceText } from "../../edit/edit.ts";
import { insertAfter, deleteSymbol } from "../../edit/insert.ts";
import { withVerify } from "../../edit/verify.ts";
import type { EditResult } from "../../edit/ack.ts";

export const LANE_NAMES = new Set(["tome_task", "tome_edit", "tome_insert", "tome_delete", "tome_replace"]);
const s = (x: unknown) => (typeof x === "string" ? x : "");

export async function refresh(root: string, r: EditResult) {
  if (!r.ok) return { error: r.text };
  if (detect(root).ready) await update({ root });
  return { ok: true, ack: r.text, hash: r.hash };
}

export async function handleLaneTool(name: string, a: Record<string, any>, root: string): Promise<any> {
  if (name === "tome_task") {
    if (!s(a.goal)) return { error: "goal is required" };
    return runTask(root, a.goal, typeof a.maxTokens === "number" ? a.maxTokens : undefined) ?? { error: "not ready: call tome_init" };
  }
  if (name === "tome_edit") {
    if (!s(a.ref) || typeof a.body !== "string") return { error: "ref and body are required" };
    const ref = resolveRef(root, a.ref), run = () => editSymbol(root, ref, a.body, s(a.expect) || undefined);
    return refresh(root, a.verify === true ? withVerify(root, ref.slice(0, ref.lastIndexOf(":")), run) : run());
  }
  if (name === "tome_insert") {
    if (!s(a.ref) || typeof a.body !== "string") return { error: "ref and body are required" };
    return refresh(root, insertAfter(root, resolveRef(root, a.ref), a.body));
  }
  if (name === "tome_delete") {
    if (!s(a.ref)) return { error: "ref is required" };
    return refresh(root, deleteSymbol(root, resolveRef(root, a.ref), a.force === true));
  }
  if (!s(a.path) || typeof a.old !== "string" || typeof a.new !== "string") return { error: "path, old and new are required" };
  return refresh(root, replaceText(root, a.path, a.old, a.new, a.force === true));
}
