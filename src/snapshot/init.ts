/** Auto-init .tome/ for a codebase. Zero-dep. */

import { buildSnapshot, isCurrent } from "./build.ts";
import { loadSnapshot, saveSnapshot } from "./store.ts";
import { afterWrite } from "./housekeeping.ts";
import type { Snapshot, InitOptions } from "../core/types.ts";

export async function init(opts: InitOptions = {}): Promise<Snapshot> {
  const root = opts.root ?? process.cwd();
  const existing = loadSnapshot(root);
  if (isCurrent(existing) && !opts.force) return existing;

  const { snap } = await buildSnapshot(root);
  saveSnapshot(root, snap);
  afterWrite(root, snap, opts.human);
  return snap;
}
