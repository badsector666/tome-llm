/** Compiler front ends for languages without a pure parser: Java, C/C++, Rust, PHP. These also report semantic errors (missing headers, unknown names), so only SYNTAX-looking errors are counted and an edit is refused only when it adds some. */

import { spawnSync } from "child_process";
import { mkdtempSync, writeFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { basename, extname, join } from "path";

const SYNTAX = /expected|unexpected|unclosed|unterminated|illegal start|not a statement|reached end of file|unmatched|invalid token|stray|parse error|syntax error|unknown start of token|mismatched/i;
const C = (std: string, lang: string): [string, string[]] => ["gcc", ["-fsyntax-only", "-x", lang, ...(std ? [std] : []), "-w"]];
const TOOL: Record<string, (f: string) => [string, string[]]> = {
  ".java": (f) => ["javac", ["-proc:none", "-Xmaxerrs", "500", "-d", join(f, ".."), f]],
  ".c": (f) => [C("", "c")[0], [...C("", "c")[1], f]],
  ".cc": (f) => ["g++", ["-fsyntax-only", "-w", f]], ".cpp": (f) => ["g++", ["-fsyntax-only", "-w", f]],
  ".rs": (f) => ["rustc", ["--emit=metadata", "--crate-type=lib", "--out-dir", join(f, ".."), f]],
  ".php": (f) => ["php", ["-l", f]],
};

/** Number of syntax-looking errors; null = no tool or it could not run. */
export function syntaxErrorCount(path: string, text: string): number | null {
  const ext = extname(path).toLowerCase(), tool = TOOL[ext];
  if (!tool) return null;
  const dir = mkdtempSync(join(tmpdir(), "tome-syn-"));
  try {
    const file = join(dir, basename(path)); writeFileSync(file, text);
    const [cmd, args] = tool(file);
    const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 10000 });
    if (r.error || r.status === null) return null;
    return `${r.stderr}\n${r.stdout}`.split("\n").filter((l) => !/^No syntax errors/i.test(l) && /error/i.test(l) && SYNTAX.test(l)).length;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
