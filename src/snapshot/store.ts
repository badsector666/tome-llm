/**
 * Read/write the snapshot file. Writes are atomic so watchers never see half a file.
 * Parsed snapshots are cached per process and validated by file identity (mtime ns + size + inode),
 * so a long-lived process (MCP server, cascade) parses a 50MB snapshot once, never per call.
 * Treat returned snapshots as read-only.
 */

import { readFileSync, existsSync, statSync, openSync, readSync, closeSync } from "fs";
import { getSnapshotPath, getTomeDir } from "./paths.ts";
import { writeAtomic, sweepStaleTmp } from "./fsutil.ts";
import type { Snapshot } from "../core/types.ts";

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** Valid JSON is not a valid snapshot: a truncated, old or hand-edited file must be rejected, not crash later. */
export function isSnapshot(x: unknown): x is Snapshot {
  if (!isObject(x) || typeof x.hash !== "string" || typeof x.root !== "string") return false;
  const st = x.stats;
  return isObject(x.tree) && isObject(x.symbols) && isObject(x.imports) && isObject(st) && typeof st.files === "number" && typeof st.symbols === "number";
}

const MAX_CACHED = 4; // roots kept in memory (workspaces); least recently used is dropped
const cache = new Map<string, { sig: string; snap: Snapshot }>();

const HEAD = Buffer.alloc(1024); // schema, root and hash are always in the first few hundred bytes
const fnv = (n: number): number => { let h = 2166136261; for (let i = 0; i < n; i++) { h ^= HEAD[i]; h = Math.imul(h, 16777619); } return h >>> 0; };

/** mtime alone is not enough: a same-size rewrite in the same clock tick keeps mtimeNs, so a cached snapshot would be returned for different bytes. */
function signature(file: string): string {
  const st = statSync(file, { bigint: true });
  const fd = openSync(file, "r");
  try { return `${st.mtimeNs}:${st.size}:${st.ino}:${fnv(readSync(fd, HEAD, 0, HEAD.length, 0))}`; }
  finally { closeSync(fd); }
}

function remember(file: string, snap: Snapshot): void {
  cache.delete(file);
  cache.set(file, { sig: signature(file), snap });
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
}

export function loadSnapshot(root: string = process.cwd()): Snapshot | null {
  const p = getSnapshotPath(root);
  if (!existsSync(p)) { cache.delete(p); return null; }
  try {
    const hit = cache.get(p);
    if (hit && hit.sig === signature(p)) {
      cache.delete(p); // refresh recency
      cache.set(p, hit);
      return hit.snap;
    }
    const parsed: unknown = JSON.parse(readFileSync(p, "utf8"));
    if (!isSnapshot(parsed)) { cache.delete(p); return null; }
    remember(p, parsed);
    return parsed;
  } catch {
    cache.delete(p);
    return null;
  }
}

export function saveSnapshot(root: string, snap: Snapshot): void {
  const dest = getSnapshotPath(root);
  writeAtomic(dest, JSON.stringify(snap));
  sweepStaleTmp(getTomeDir(root)); // temp files of writers that died mid-write
  remember(dest, snap);
}
