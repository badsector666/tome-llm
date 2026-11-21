/** Bench paths: all under <tome-root>/bench/ */

import { join, resolve } from "path";
import { fileURLToPath } from "url";

const here = fileURLToPath(new URL(".", import.meta.url));
export const BENCH_ROOT = resolve(here, "..");
export const TOME_ROOT = resolve(BENCH_ROOT, "..");
export const WORK_DIR = join(BENCH_ROOT, "work");
export const RESULTS_DIR = join(BENCH_ROOT, "results");
export const TARGETS_PATH = join(BENCH_ROOT, "targets.json");

export function targetDir(id: string): string {
  return join(WORK_DIR, id);
}

export function resultPath(id: string, stamp?: string): string {
  const s = stamp || new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return join(RESULTS_DIR, `${id}-${s}.json`);
}
