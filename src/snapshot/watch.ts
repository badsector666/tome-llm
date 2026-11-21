/** Watch mode: re-run incremental update on FS changes. Zero-dep. */

import { watch as fsWatch } from "fs";
import { update } from "./update.ts";

export type WatchOptions = {
  root?: string;
  debounceMs?: number;
  human?: boolean;
  onUpdate?: (info: { changed: string[]; hash: string }) => void;
};

const IGNORED_PREFIXES = [".tome", "node_modules", ".git"];

export function watch(opts: WatchOptions = {}): { close: () => void } {
  const root = opts.root ?? process.cwd();
  const debounceMs = opts.debounceMs ?? 400;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  let running = false;
  let again = false;

  const run = async () => {
    if (closed) return;
    if (running) { again = true; return; } // never overlap two updates
    running = true;
    try {
      const { snap, changed } = await update({ root, human: opts.human });
      opts.onUpdate?.({ changed, hash: snap.hash });
      if (changed.length) {
        console.error(`[tome watch] ${changed.length} change(s) → ${snap.hash.slice(0, 8)}`);
      }
    } catch (e: any) {
      console.error("[tome watch] update failed:", e?.message || e);
    } finally {
      running = false;
      if (again) { again = false; trigger(); }
    }
  };

  const trigger = () => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, debounceMs);
  };

  const watchers: ReturnType<typeof fsWatch>[] = [];
  try {
    watchers.push(
      fsWatch(root, { recursive: true }, (_ev, filename) => {
        if (!filename) return;
        const f = filename.replace(/\\/g, "/");
        if (IGNORED_PREFIXES.some((p) => f.startsWith(p))) return;
        trigger();
      })
    );
  } catch {
    // fallback: non-recursive on root only
    try {
      watchers.push(fsWatch(root, () => trigger()));
    } catch (e) {
      console.error("[tome watch] cannot watch:", e);
    }
  }

  console.error(`[tome watch] watching ${root} (debounce ${debounceMs}ms)`);

  return {
    close: () => {
      closed = true;
      if (timer) clearTimeout(timer);
      for (const w of watchers) {
        try { w.close(); } catch {}
      }
    },
  };
}
