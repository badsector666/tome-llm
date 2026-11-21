/** Where Tome keeps its index on disk. */

import { join } from "path";

export const TOME_DIR = ".tome";
export const SNAPSHOT_FILE = "snapshot.json";

export function getTomeDir(root: string = process.cwd()): string {
  return join(root, TOME_DIR);
}

export function getSnapshotPath(root: string = process.cwd()): string {
  return join(getTomeDir(root), SNAPSHOT_FILE);
}
