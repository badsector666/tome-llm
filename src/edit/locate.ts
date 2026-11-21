/** Find one symbol in a file for editing: confined path, live parse, ambiguity refused. */

import { readFileSync } from "fs";
import { confine } from "../core/confine.ts";
import { extractSymbolsFor } from "../extract/lang.ts";
import { symbolCandidates } from "../core/slice.ts";
import { fail } from "./ack.ts";
import type { EditResult } from "./ack.ts";
import type { SymbolLoc } from "../core/types.ts";

export type Located = { path: string; abs: string; content: string; eol: string; lines: string[]; t: SymbolLoc; syms: SymbolLoc[] };

export function locate(root: string, ref: string): Located | EditResult {
  const i = ref.lastIndexOf(":");
  if (i <= 0) return fail("ref must be path:symbol");
  const path = ref.slice(0, i), name = ref.slice(i + 1);
  const c = confine(root, path);
  if (!c.ok) return fail(c.error, path);
  const content = readFileSync(c.abs, "utf8");
  const syms = extractSymbolsFor(path, content);
  const found = symbolCandidates(syms, name);
  if (!found.length) return fail(`symbol-not-found: ${name}`, path);
  if (found.length > 1) return fail(`ambiguous: ${name} at lines ${found.map((s) => s.start).join(",")}; use Class.method`, path);
  return { path, abs: c.abs, content, eol: content.includes("\r\n") ? "\r\n" : "\n", lines: content.split(/\r?\n/), t: found[0], syms };
}

export const isFail = (x: Located | EditResult): x is EditResult => "ok" in x;
