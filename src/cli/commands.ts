/** Index-management commands: status, init, update, position, watch, mcp. */

import { detect } from "../snapshot/detect.ts";
import { init } from "../snapshot/init.ts";
import { update } from "../snapshot/update.ts";
import { positionString } from "../core/focus.ts";
import { gitDelta } from "../adapters/git.ts";
import type { Args } from "./args.ts";

export function requireReady(root: string): void {
  if (!detect(root).ready) {
    console.error("Run `tome init`");
    process.exit(1);
  }
}

export async function cmdStatus(root: string) {
  const d = detect(root);
  console.log(JSON.stringify({ ...d, git: gitDelta(root) }, null, 2));
  process.exit(d.ready ? 0 : 1);
}

export async function cmdInit(root: string, a: Args) {
  const snap = await init({ root, force: a.has("--force"), human: a.has("--human") });
  if (a.has("--agents")) {
    const { writeGuides } = await import("../agents/write.ts");
    for (const g of writeGuides(root)) console.error(`${g.file}: ${g.action}`);
  }
  console.log(JSON.stringify({
    ok: true, hash: snap.hash, files: snap.stats.files,
    symbols: snap.stats.symbols, bytes: snap.stats.bytes,
  }, null, 2));
}

export async function cmdUpdate(root: string, a: Args) {
  const { snap, changed, mode } = await update({
    root, force: a.has("--force"), human: a.has("--human"),
  });
  console.log(JSON.stringify({
    ok: true, mode, hash: snap.hash, files: snap.stats.files,
    symbols: snap.stats.symbols, changed: changed.slice(0, 20),
  }, null, 2));
}

export function cmdPosition(root: string) {
  requireReady(root);
  console.log(positionString(root));
}

export async function cmdWatch(root: string, a: Args) {
  const { watch } = await import("../snapshot/watch.ts");
  const w = watch({ root, human: a.has("--human") });
  process.on("SIGINT", () => { w.close(); process.exit(0); });
  await new Promise(() => {});
}

export async function cmdMcp(root: string) {
  const { runMcp } = await import("../adapters/mcp/server.ts");
  await runMcp(root);
}
