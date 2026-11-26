/** Crash- and race-safe file helpers for .tome/: atomic writes, stale temp sweeping, a tiny cross-process lock. */

import { writeFileSync, renameSync, readdirSync, unlinkSync, mkdirSync, rmSync, statSync } from "fs";
import { join, dirname, basename } from "path";

const LOCK_STALE_MS = 10_000;
const sleepCell = new Int32Array(new SharedArrayBuffer(4));
const sleep = (ms: number) => void Atomics.wait(sleepCell, 0, 0, ms);

/** Write via a temp file + rename, so a reader sees the old file or the new one, never half of one. */
let writeHook: ((file: string) => void) | undefined;
export const setWriteHook = (fn?: (file: string) => void) => { writeHook = fn; };

export function writeAtomic(file: string, data: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, data, "utf8");
  try {
    renameSync(tmp, file);
  } catch (e: any) {
    // Windows refuses rename over an existing/open target (EPERM). Retry briefly for
    // readers to release it, then replace explicitly; writers are serialised by withLock.
    if (e?.code !== "EPERM" && e?.code !== "EBUSY" && e?.code !== "EEXIST") throw e;
    for (let i = 0; i < 20; i++) {
      try { renameSync(tmp, file); writeHook?.(file); return; } catch (e2: any) {
        if (e2?.code !== "EPERM" && e2?.code !== "EBUSY") throw e2;
        sleep(5);
      }
    }
    rmSync(file, { force: true });
    renameSync(tmp, file);
  }
  writeHook?.(file);
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e?.code === "EPERM"; // exists but not ours
  }
}

/** Remove "<name>.<pid>.tmp" files left behind by writers that died (kill -9, power loss). */
export function sweepStaleTmp(dir: string): void {
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return; }
  for (const n of names) {
    const m = /\.(\d+)\.tmp$/.exec(n);
    if (m && Number(m[1]) !== process.pid && !alive(Number(m[1]))) {
      try { unlinkSync(join(dir, n)); } catch {}
    }
  }
}

/**
 * Serialise a read-modify-write across processes (mkdir is atomic). A stale lock is broken after 10s;
 * if the lock cannot be taken within `timeoutMs` the work still runs (best effort beats failing a query).
 */
export function withLock<T>(lockPath: string, fn: () => T, timeoutMs = 3000): T {
  const start = Date.now();
  let held = false;
  while (!held) {
    try {
      mkdirSync(lockPath);
      held = true;
    } catch (e: any) {
      if (e?.code !== "EEXIST") throw e;
      try {
        if (Date.now() - statSync(lockPath).mtimeMs > LOCK_STALE_MS) { rmSync(lockPath, { recursive: true, force: true }); continue; }
      } catch {}
      if (Date.now() - start > timeoutMs) break;
      sleep(2 + Math.random() * 8);
    }
  }
  try {
    return fn();
  } finally {
    if (held) rmSync(lockPath, { recursive: true, force: true });
  }
}

export const tmpName = (file: string) => `${basename(file)}.${process.pid}.tmp`;
