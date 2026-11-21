/** CLI for the rails: task, edit, replace. Edits read the new body from stdin so no shell quoting is needed. */

import { readFileSync } from "fs";
import { runTask, formatTask } from "../lane/task.ts";
import { resolveRef } from "../lane/choices.ts";
import { editSymbol, replaceText } from "../edit/edit.ts";
import { insertAfter, deleteSymbol } from "../edit/insert.ts";
import { withVerify } from "../edit/verify.ts";
import { logCall } from "../stats/log.ts";
import { detect } from "../snapshot/detect.ts";
import { update } from "../snapshot/update.ts";
import { requireReady } from "./commands.ts";
import type { EditResult } from "../edit/ack.ts";
import type { Args } from "./args.ts";

export async function cmdTask(root: string, a: Args) {
  requireReady(root);
  const goal = a.positional.join(" ");
  if (!goal) { console.error('usage: tome task "<goal>" [--budget N]'); process.exit(1); }
  const r = runTask(root, goal, a.value("--budget") === undefined ? undefined : a.num("--budget", 900));
  if (!r) { console.error("tome: task failed"); process.exit(1); }
  console.log(a.has("--json") ? JSON.stringify(r, null, 2) : formatTask(r));
}

async function finish(root: string, r: EditResult, tool: string) {
  logCall(root, tool, {}, r.text);
  if (!r.ok) { console.error(`tome: ${r.text}`); process.exit(1); }
  if (detect(root).ready) await update({ root });
  console.log(r.text);
}

export async function cmdEdit(root: string, a: Args) {
  const ref = a.positional[0];
  if (!ref) { console.error("usage: tome edit path:symbol [--expect h:xxxx] < new-body"); process.exit(1); }
  const full = resolveRef(root, ref), body = readFileSync(0, "utf8");
  const run = () => editSymbol(root, full, body, a.value("--expect"));
  await finish(root, a.has("--verify") ? withVerify(root, full.slice(0, full.lastIndexOf(":")), run) : run(), "tome_edit");
}

export async function cmdReplace(root: string, a: Args) {
  const path = a.positional[0], old = a.value("--old"), repl = a.value("--new");
  if (!path || old === undefined || repl === undefined) { console.error("usage: tome replace path --old TEXT --new TEXT"); process.exit(1); }
  await finish(root, replaceText(root, path, old, repl, a.has("--force")), "tome_replace");
}

export async function cmdInsert(root: string, a: Args) {
  if (!a.positional[0]) { console.error("usage: tome insert <ref> < new-code   (adds a symbol after <ref>)"); process.exit(1); }
  await finish(root, insertAfter(root, resolveRef(root, a.positional[0]), readFileSync(0, "utf8")), "tome_insert");
}

export async function cmdDelete(root: string, a: Args) {
  if (!a.positional[0]) { console.error("usage: tome delete <ref> [--force]"); process.exit(1); }
  await finish(root, deleteSymbol(root, resolveRef(root, a.positional[0]), a.has("--force")), "tome_delete");
}
