/** Detect whether Tome is ready for a given root. O(1). */

import { existsSync } from "fs";
import { getSnapshotPath } from "./paths.ts";
import { loadSnapshot } from "./store.ts";
import type { DetectResult } from "../core/types.ts";

export function detect(root: string = process.cwd()): DetectResult {
  if (!existsSync(getSnapshotPath(root))) {
    return {
      ready: false,
      root,
      message: "Tome not initialized. Run `tome init` or call init().",
    };
  }
  const snap = loadSnapshot(root);
  if (!snap) {
    return {
      ready: false,
      root,
      message: "Corrupt .tome/snapshot.json. Re-run `tome init --force`.",
    };
  }
  return {
    ready: true,
    root,
    snapshotHash: snap.hash,
    ageMs: Date.now() - (snap.created || 0),
    message: `Ready. Snapshot ${snap.hash.slice(0, 8)}… (${snap.stats?.files ?? 0} files)`,
  };
}
