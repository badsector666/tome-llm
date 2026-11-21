/** Map "path:line" mentions in tool output to the symbol that contains the line. */

import { loadSnapshot } from "../snapshot/store.ts";

const AT = /([\w./@-]+\.[a-z]{1,4}):(\d+)/i;

export function symbolAt(root: string, line: string): string | null {
  const m = AT.exec(line);
  const snap = loadSnapshot(root);
  if (!m || !snap) return null;
  const path = m[1].replace(/^\.\//, "").replace(root + "/", "");
  const n = Number(m[2]);
  const hit = Object.values(snap.symbols)
    .filter((s) => s.path === path && s.start <= n && n <= s.end)
    .sort((a, b) => a.end - a.start - (b.end - b.start))[0];
  return hit ? `${hit.path}:${hit.name}` : null;
}
