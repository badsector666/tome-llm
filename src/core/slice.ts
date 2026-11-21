/** On-demand body slice for path[:symbol] under a tiny budget. Never reads outside the root. */

import { readFileSync, statSync, existsSync, realpathSync } from "fs";
import { resolve, relative, isAbsolute } from "path";
import { getSnapshotPath } from "../snapshot/paths.ts";
import { estimateTokens } from "./tokens.ts";
import { extractSymbolsFor } from "../extract/lang.ts";
import { hashText } from "../edit/ack.ts";
import type { SymbolLoc } from "./types.ts";

/** Exact name wins; `name#n` selects the n-th same-named declaration (1-based, `#1` = plain name); otherwise a bare member name. */
export function symbolCandidates(syms: SymbolLoc[], ref: string): SymbolLoc[] {
  const exact = syms.filter((s) => s.name === ref);
  if (exact.length) return exact;
  const m = /^(.*)#(\d+)$/.exec(ref);
  if (!m) return syms.filter((s) => s.name.endsWith(`.${ref}`));
  const group = syms.filter((s) => s.name === m[1] || s.name.startsWith(`${m[1]}#`)).sort((a, b) => a.start - b.start);
  const one = group[Number(m[2]) - 1];
  return one ? [one] : [];
}

export type SliceResult = {
  ok: boolean;
  text: string;
  used: number;
  path?: string;
  name?: string;
  hash?: string; // short hash of the symbol body; pass it to tome_edit as `expect`
};

const FALLBACK_LINES = 80;

function isFile(p: string): boolean {
  try { return statSync(p).isFile(); } catch { return false; }
}

function fail(text: string, path?: string): SliceResult {
  return { ok: false, text, used: 0, path };
}

/** Keep whole lines while they fit the budget (always at least a truncated first line). */
function clip(header: string, lines: string[], maxTokens: number): { text: string; used: number } {
  const out = [header];
  let used = estimateTokens(header + "\n");
  for (const line of lines) {
    const cost = estimateTokens(line + "\n");
    if (used + cost > maxTokens) {
      if (out.length === 1) out.push(line.slice(0, Math.max(0, (maxTokens - used) * 4)));
      break;
    }
    out.push(line);
    used += cost;
  }
  const text = out.join("\n");
  return { text, used: Math.min(estimateTokens(text), maxTokens) };
}

export function sliceSymbol(root: string, ref: string, maxTokens = 400): SliceResult {
  if (!existsSync(getSnapshotPath(root))) return fail("not-ready"); // existence only: never parse the snapshot to slice a file

  if (ref.includes("\0")) return fail("invalid-path");
  // A file literally named "a:b.ts" wins over the path:symbol reading of "a:b.ts".
  let path = ref;
  let name: string | undefined;
  const i = ref.lastIndexOf(":");
  if (i > 0 && !isFile(resolve(root, ref))) {
    path = ref.slice(0, i);
    name = ref.slice(i + 1);
  }

  const abs = resolve(root, path);
  const rel = relative(resolve(root), abs);
  if (rel.startsWith("..") || isAbsolute(rel)) return fail("outside-root", path);
  try {
    // The path string can look inside the root while a symlink leads out: judge the real location.
    const real = relative(realpathSync(root), realpathSync(abs));
    if (real.startsWith("..") || isAbsolute(real)) return fail("outside-root", path);
  } catch {
    return fail("missing-file", path);
  }

  let content: string;
  try {
    if (!statSync(abs).isFile()) return fail("not-a-file", path);
    content = readFileSync(abs, "utf8");
  } catch {
    return fail("missing-file", path);
  }

  const lines = content.split("\n");
  const syms = extractSymbolsFor(path, content);
  const target = name ? symbolCandidates(syms, name)[0] : syms[0];
  if (name && !target) return fail(`symbol-not-found: ${name}`, path);

  if (!target) {
    const r = clip(`### ${path}`, lines.slice(0, FALLBACK_LINES), maxTokens);
    return { ok: true, ...r, path };
  }
  const body = lines.slice(target.start - 1, target.end);
  const r = clip(`### ${path}:${target.name}`, body, maxTokens);
  return { ok: true, ...r, path, name: target.name, hash: hashText(body.join("\n")) };
}
