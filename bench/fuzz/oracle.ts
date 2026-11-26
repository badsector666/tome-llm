/** Optional independent check: the TypeScript compiler counts syntax errors in a .ts file. Absent (not installed) → null and the fuzz run skips that measurement. */

import { createRequire } from "module";
import { dirname, join } from "path";

function load(): any {
  const tryFrom = (dir: string) => { try { const t = createRequire(join(dir, "x.js"))("typescript"); return t.transpileModule ? t : null; } catch { return null; } };
  const local = tryFrom(process.cwd());
  if (local) return local;
  const roots = [
    join(process.env.APPDATA ?? "", "npm", "node_modules"),
    join(dirname(dirname(process.execPath)), "lib", "node_modules"),
    "/usr/local/lib/node_modules",
    "/usr/lib/node_modules",
  ];
  for (const root of roots) { const t = tryFrom(root); if (t) return t; }
  return null;
}
const ts = load();

export const hasOracle = !!ts;
/** Number of syntax errors, or null when there is no oracle or the file is not TypeScript. */
export function syntaxErrors(path: string, text: string): number | null {
  if (!ts || !path.endsWith(".ts")) return null;
  return ts.transpileModule(text, { fileName: path, reportDiagnostics: true, compilerOptions: { target: "ES2022", module: "ESNext" } }).diagnostics?.length ?? 0;
}
