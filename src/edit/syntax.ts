/** Syntax check with the parser already on the machine: Bun's transpiler for JS/TS (in-process), python3, ruby and gofmt when installed. Used only to catch an edit that BREAKS a file that parsed before: files that were already broken are never blocked. Unknown language or missing tool → no opinion. */

import { spawnSync } from "child_process";
import { extname } from "path";

const BUN_LOADER: Record<string, string> = { ".ts": "ts", ".tsx": "tsx", ".js": "js", ".jsx": "jsx", ".mjs": "js", ".cjs": "js" };
const TOOLS: Record<string, [string, string[]]> = {
  ".py": ["python3", ["-c", "import ast,sys; ast.parse(sys.stdin.read())"]],
  ".rb": ["ruby", ["-c"]],
  ".go": ["gofmt", ["-e"]],
};

/** null = parses (or no opinion); string = the first error. */
export function syntaxError(path: string, text: string): string | null {
  const ext = extname(path).toLowerCase();
  const loader = BUN_LOADER[ext];
  if (loader && typeof Bun !== "undefined") {
    try { new Bun.Transpiler({ loader: loader as any }).transformSync(text); return null; }
    catch (e: any) { const m = e?.errors?.[0] ?? e; return `${m?.position ? `line ${m.position.line}: ` : ""}${String(m?.message ?? e).split("\n")[0]}`; }
  }
  const t = TOOLS[ext];
  if (!t) return null;
  const r = spawnSync(t[0], t[1], { input: text, encoding: "utf8", timeout: 5000 });
  if (r.error || r.status === null) return null; // tool missing or timed out: no opinion
  return r.status === 0 ? null : (r.stderr || r.stdout).split("\n").find((l) => l.trim()) ?? "syntax error";
}
