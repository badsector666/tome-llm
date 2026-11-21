/** CLI for deterministic ops: refs, rename, check, batch (JSON ops on stdin). */

import { readFileSync } from "fs";
import { scanRefs, formatRefs } from "../ops/refs.ts";
import { renameSymbol } from "../ops/rename.ts";
import { runCheck } from "../ops/check.ts";
import { runBatch } from "../ops/batch.ts";
import { logCall } from "../stats/log.ts";
import { detect } from "../snapshot/detect.ts";
import { update } from "../snapshot/update.ts";
import { requireReady } from "./commands.ts";
import type { Args } from "./args.ts";

export function cmdRefs(root: string, a: Args) {
  requireReady(root);
  const name = a.positional[0] ?? "";
  const files = scanRefs(root, name, a.has("--all"));
  if (!files) { console.error("usage: tome refs <identifier>"); process.exit(1); }
  console.log(formatRefs(name, files));
}

async function done(root: string, r: { ok: boolean; text: string }, wrote: boolean, tool: string) {
  logCall(root, tool, {}, r.text);
  if (!r.ok) { console.error(`tome: ${r.text}`); process.exit(1); }
  if (wrote && detect(root).ready) await update({ root });
  console.log(r.text);
}

export async function cmdRename(root: string, a: Args) {
  requireReady(root);
  const [from, to] = a.positional;
  if (!from || !to) { console.error("usage: tome rename <from> <to> [--apply]"); process.exit(1); }
  const apply = a.has("--apply");
  await done(root, renameSymbol(root, from, to, apply, a.has("--all")), apply, "tome_rename");
}

export async function cmdCheck(root: string, a: Args) {
  const r = runCheck(root, a.positional[0] ?? "test", a.value("--budget") === undefined ? undefined : a.num("--budget", 300));
  console.log(r.text);
  process.exit(r.ok ? 0 : 1);
}

export async function cmdBatch(root: string) {
  let ops: unknown;
  try { ops = JSON.parse(readFileSync(0, "utf8")); } catch { console.error("tome: stdin must be a JSON array of ops"); process.exit(1); }
  await done(root, runBatch(root, ops), true, "tome_batch");
}
