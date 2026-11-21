/** Lightweight dependency edges: imports and cross-file calls. */

import { extractImportsFor, extractSymbolsFor } from "./lang.ts";

const CALL_RE = /\b([A-Za-z_][\w]*)\s*\(/g;

const KEYWORDS = new Set([
  "if", "for", "while", "switch", "catch", "function", "return", "await",
  "typeof", "new", "import", "export", "class", "const", "let", "var",
]);

export type Edge = { from: string; to: string; kind: "import" | "call" };

export function extractCallNames(content: string): string[] {
  const set = new Set<string>();
  const re = new RegExp(CALL_RE.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    if (m[1] && !KEYWORDS.has(m[1])) set.add(m[1]);
  }
  return [...set].slice(0, 40);
}

export function extractEdges(
  path: string,
  content: string,
  symbolIndex: Record<string, { path: string }>
): Edge[] {
  const edges: Edge[] = [];
  for (const imp of extractImportsFor(path, content)) {
    edges.push({ from: path, to: imp, kind: "import" });
  }
  const localNames = new Set(extractSymbolsFor(path, content).map((s) => s.name));
  for (const name of extractCallNames(content)) {
    if (localNames.has(name)) continue;
    const key = Object.keys(symbolIndex).find((k) => k.endsWith(":" + name));
    if (key) edges.push({ from: path, to: key, kind: "call" });
  }
  return edges.slice(0, 30);
}
