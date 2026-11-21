/** Skeleton rendering: the compact text an LLM actually sees for a file. */

import { extractImportsFor, extractSymbolsFor } from "./lang.ts";

export type SkeletonEntry = { name: string; sig: string };

/** Structured skeleton: imports line (or "") plus one entry per symbol, in source order. */
export function skeletonParts(path: string, content: string): { imports: string; entries: SkeletonEntry[] } {
  const imports = extractImportsFor(path, content).join(", ");
  const entries = extractSymbolsFor(path, content).map((s) => ({ name: s.name, sig: s.sig }));
  return { imports, entries };
}

export function compactSkeleton(path: string, content: string): string {
  const { imports, entries } = skeletonParts(path, content);
  const lines: string[] = [];
  if (imports) lines.push(`// imports: ${imports}`);
  for (const e of entries) lines.push(e.sig); // sigs already start with function/class/type/const/method
  return lines.join("\n") || "// empty";
}

export function denseSkeleton(path: string, content: string): string {
  return compactSkeleton(path, content)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && l !== "// empty")
    .map((l) => l.replace(/^\/\/ imports:\s*/, "i:"))
    .join("\n");
}
