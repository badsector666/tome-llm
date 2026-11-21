/** Incremental snapshot update: unchanged files are never re-read. */

import { buildSnapshot, isCurrent } from "./build.ts";
import { loadSnapshot, saveSnapshot } from "./store.ts";
import { afterWrite } from "./housekeeping.ts";
import { gitDelta } from "../adapters/git.ts";
import type { Snapshot, InitOptions } from "../core/types.ts";

export async function update(opts: InitOptions = {}): Promise<{
  snap: Snapshot;
  changed: string[];
  mode: "full" | "incremental";
}> {
  const root = opts.root ?? process.cwd();
  const prev = opts.force ? null : loadSnapshot(root);
  const usable = isCurrent(prev) ? prev : undefined;

  const built = await buildSnapshot(root, usable);
  const { changed } = built;
  // Nothing changed: keep the existing snapshot (no 50MB rewrite just to record "nothing happened").
  const snap = usable && changed.length === 0 ? usable : built.snap;
  if (snap === built.snap) saveSnapshot(root, snap);
  if (snap === built.snap || opts.human) afterWrite(root, snap, opts.human);

  if (usable) {
    for (const c of gitDelta(root).changed) {
      if (!changed.includes(c)) changed.push(c);
    }
  }
  return { snap, changed, mode: usable ? "incremental" : "full" };
}
