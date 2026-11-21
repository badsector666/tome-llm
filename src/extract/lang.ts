/** Language registry: one interface per language; everything else (build, rank, slice, skeleton) is language-agnostic. */

import type { Snapshot, SymbolLoc } from "../core/types.ts";
import { extractSymbols as jsSymbols, extractImports as jsImports } from "./symbols.ts";
import { resolveJsImport } from "./resolve-js.ts";
import { extractPySymbols } from "./py-symbols.ts";
import { extractPyImports, resolvePyImport } from "./py-imports.ts";
import { NATIVE } from "./gen/registry.ts";
import { IMPORTS } from "./gen/imports.ts";
import { maskSource } from "./mask.ts";
import { maskPython } from "./py-mask.ts";
import { maskWith } from "./gen/mask.ts";

export type Language = {
  id: string;
  exts: string[]; // lowercase, with the dot
  extractSymbols(path: string, content: string): SymbolLoc[];
  extractImports(content: string): string[];
  resolveImport(snap: Snapshot, from: string, spec: string): string | null;
  maskLines?(content: string): string[]; // comments and string contents blanked, columns kept; absent = no mask available
};

const javascript: Language = {
  id: "javascript",
  exts: [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"],
  extractSymbols: jsSymbols,
  extractImports: jsImports,
  resolveImport: resolveJsImport,
  maskLines: maskSource,
};

const python: Language = {
  id: "python",
  exts: [".py"],
  extractSymbols: extractPySymbols,
  extractImports: extractPyImports,
  resolveImport: resolvePyImport,
  maskLines: (c) => maskPython(c).masked,
};

const native: Language[] = NATIVE.map((n) => ({ id: n.id, exts: n.exts, extractSymbols: n.symbols, extractImports: IMPORTS[n.id]?.extract ?? (() => []), resolveImport: IMPORTS[n.id]?.resolve ?? (() => null), maskLines: n.mask ? (c: string) => maskWith(c, n.mask!) : undefined }));

export const LANGUAGES: Language[] = [javascript, python, ...native];

const byExt = new Map<string, Language>();
for (const l of LANGUAGES) for (const e of l.exts) byExt.set(e, l);

export const CODE_EXTENSIONS: string[] = [...byExt.keys()];

export function languageOf(path: string): Language | null {
  const dot = path.lastIndexOf(".");
  return dot < 0 ? null : byExt.get(path.slice(dot).toLowerCase()) ?? null;
}

/** Masked lines for a file, or null when the language has no mask (Ruby): callers then fall back to raw text. */
export const maskedLinesFor = (path: string, content: string): string[] | null => languageOf(path)?.maskLines?.(content) ?? null;
export const isCode = (path: string) => languageOf(path) !== null;

/** Symbols for any supported file; [] for everything else. */
export const extractSymbolsFor = (path: string, content: string): SymbolLoc[] => languageOf(path)?.extractSymbols(path, content) ?? [];
export const extractImportsFor = (path: string, content: string): string[] => languageOf(path)?.extractImports(content) ?? [];
