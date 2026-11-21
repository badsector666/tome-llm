/** Scope-aware shadow check for rename/refs: a local declaration hides the symbol only inside the scope that owns it. Heuristic on masked code, conservative about types. */

import { extractSymbolsFor } from "../extract/lang.ts";
import type { SymbolLoc } from "../core/types.ts";
import { extname } from "path";
import { blockMap, arrowRange } from "./block.ts";

const JS = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"]);
const PY = new Set([".py"]), GO = new Set([".go"]);
const BRACE = new Set([".java", ".cs", ".go"]);
const TYPED = new Set([".java", ".cs", ".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".hh", ".hxx", ".ipp"]);
const w = (n: string) => `(?<![\\w$])${n.replace(/\$/g, "\\$")}(?![\\w$])`;
const arrowRe = (n: string) => new RegExp(`(?:\\(|,|\\s)\\s*${w(n)}\\s*(?:,[^)]*)?\\)?\\s*=>`);

function declPatterns(ext: string, n: string): RegExp[] {
  if (PY.has(ext)) return [new RegExp(`^\\s*${w(n)}\\s*(?:[:+\\-*/|&]?=)(?!=)`, "m"), new RegExp(`\\bfor\\s+[\\w,\\s()]*${w(n)}[\\w,\\s()]*\\bin\\b`), new RegExp(`\\bas\\s+${w(n)}`), new RegExp(`\\blambda\\s+${w(n)}\\b`)];
  const out = [
    new RegExp(`\\b(?:const|let|var|val|auto)\\s+(?:mut\\s+)?${w(n)}`),
    new RegExp(`\\b(?:const|let|var)\\s*[{\\[][^=;]*${w(n)}(?!\\s*:)[^=;]*[}\\]]\\s*=`),
    new RegExp(`\\bcatch\\s*\\(\\s*${w(n)}`), new RegExp(`\\b(?:function|class)\\s+${w(n)}`),
    new RegExp(`${w(n)}\\s*:=`), new RegExp(`\\b[A-Z][\\w<>\\[\\],.?]*\\s+${w(n)}\\s*[=;,)]`),
  ];
  if (BRACE.has(ext)) out.push(new RegExp(`\\bvar\\s+${w(n)}\\b`), new RegExp(`(?:^|[,(\\s])${w(n)}\\s*:=`), new RegExp(`\\b(?:int|long|double|float|boolean|byte|char|short|string|bool|object|decimal|dynamic)\\s+${w(n)}\\b`));
  return out;
}

function bindsParam(header: string, n: string, ext: string): boolean {
  if (new RegExp(`(?:=|\\()\\s*(?:async\\s+)?${w(n)}\\s*=>`).test(header)) return true;
  const open = header.indexOf("("), close = header.indexOf(")", open), segs = (open < 0 ? "" : header.slice(open + 1, close < 0 ? undefined : close)).split(",");
  return segs.some((seg) => {
    const s = seg.trim().replace(/[)\]]+$/, "");
    if (/^[{[]/.test(s)) return new RegExp(`${w(n)}(?!\\s*:)`).test(s);
    if (TYPED.has(ext)) return /([A-Za-z_$][\w$]*)\s*$/.exec(s.split("=")[0].trim())?.[1] === n;
    return /^(?:\.\.\.|\*\*?|(?:public|private|protected|readonly|final)\s+)*([A-Za-z_$][\w$]*)/.exec(s)?.[1] === n;
  });
}

/** 1-based inclusive line ranges where `name` is a local, not the symbol. The definition itself is never a shadow. */
export function shadowRanges(path: string, text: string, masked: string[], name: string): [number, number][] {
  const ext = extname(path).toLowerCase(), decls = declPatterns(ext, name), out: [number, number][] = [];
  const syms = extractSymbolsFor(path, text);
  for (const s of syms) {
    if ((s.kind !== "fn" && s.kind !== "method") || s.name.slice(s.name.lastIndexOf(".") + 1) === name) continue;
    const lines = masked.slice(s.start - 1, s.end), body = lines.join("\n");
    if (PY.has(ext) && new RegExp(`\\b(?:global|nonlocal)\\s+[^\\n]*${w(name)}`).test(body)) continue;
    const head = lines.slice(0, Math.max(1, Math.min(4, lines.findIndex((l) => l.includes("{")) + 1 || 4))).join(" "), param = bindsParam(head, name, ext);
    if (!param && !decls.some((re) => re.test(body)) && !(JS.has(ext) && arrowRe(name).test(body))) continue;
    if (param) out.push([s.start, s.end]);
    else if (JS.has(ext)) out.push(...narrowJs(lines, s.start, name, decls, body));
    else if (BRACE.has(ext)) out.push(...narrowBrace(lines, s.start, decls));
    else if (PY.has(ext)) out.push(...narrowPy(lines, s.start, name, decls));
    else out.push([s.start, s.end]);
  }
  out.push(...classFields(syms, masked, ext, name));
  return out;
}

/** JS/TS: `let`/`const` live in their block, and an arrow's parameter lives in the arrow. `var`, catch, class and destructure keep the whole function. */
function narrowJs(lines: string[], start: number, name: string, decls: RegExp[], body: string): [number, number][] {
  const block = new RegExp(`\\b(?:const|let)\\s+${w(name)}`), arrow = arrowRe(name);
  const rest = decls.filter((re) => !re.source.startsWith("\\b(?:const|let|var|val|auto)") && re.test(body));
  const bare = lines.map((l) => l.replace(block, "").replace(arrow, ""));
  if (rest.some((re) => re.test(bare.join("\n"))) || /\bvar\s/.test(body) && new RegExp(`\\bvar\\s+${w(name)}`).test(body)) return [[start, start + lines.length - 1]];
  const map = blockMap(lines, start), out: [number, number][] = [];
  lines.forEach((l, i) => {
    if (block.test(l)) out.push(map[i] ?? [start, start + lines.length - 1]);
    else if (arrow.test(l)) out.push(arrowRange(lines, i, start));
  });
  return out;
}

/** Java/C#/Go: parameters stay whole-function; locals (including `var` and Go `:=`) narrow to their brace block. */
function narrowBrace(lines: string[], start: number, decls: RegExp[]): [number, number][] {
  const map = blockMap(lines, start), out: [number, number][] = [], header = /^\s*(?:if|for|switch)\b[^;{]*(?::=|\bvar\s|\b(?:int|string|bool|long|double|float)\s)/;
  lines.forEach((l, i) => { if (decls.some((re) => re.test(l))) out.push(header.test(l) ? [start, start + lines.length - 1] : map[i] ?? [start, start + lines.length - 1]); });
  return out;
}

/** Python: `if`/`for` are not scopes; only nested defs/classes, lambdas and comprehensions are. */
function narrowPy(lines: string[], start: number, name: string, decls: RegExp[]): [number, number][] {
  const scopes = pyScopes(lines, start), inner = new RegExp(`\\blambda\\b[^\\n]*${w(name)}|[\\{\\[][^\\n]*\\bfor\\s+${w(name)}\\s+in\\b`), out: [number, number][] = [];
  lines.forEach((l, i) => { if (decls.some((re) => re.test(l))) out.push(inner.test(l) ? [start + i, start + i] : scopes[i] ?? [start, start + lines.length - 1]); });
  return out;
}

/** Innermost indentation-delimited def/class range per line (0-based indices in, 1-based lines out). */
function pyScopes(lines: string[], first: number): ([number, number] | null)[] {
  const out: ([number, number] | null)[] = new Array(lines.length).fill(null), stack: { indent: number; from: number }[] = [];
  lines.forEach((l, i) => {
    if (!l.trim()) return;
    const indent = l.length - l.trimStart().length;
    while (stack.length && stack[stack.length - 1].indent >= indent) {
      const s = stack.pop()!, end = i - 1;
      for (let k = s.from; k <= end; k++) if (!out[k]) out[k] = [first + s.from, first + end];
    }
    if (/^\s*(?:async\s+)?(?:def|class)\s+\w/.test(l)) stack.push({ indent, from: i });
  });
  while (stack.length) { const s = stack.pop()!; for (let k = s.from; k < lines.length; k++) if (!out[k]) out[k] = [first + s.from, first + lines.length - 1]; }
  return out;
}

/** A field with the same name hides member uses: Java/C# across the class, Python/Go at `.name` uses. */
function classFields(syms: SymbolLoc[], lines: string[], ext: string, name: string): [number, number][] {
  const field = PY.has(ext) ? new RegExp(`^\\s*${w(name)}\\s*(?::[^=]+)?=(?!=)`) : GO.has(ext) ? new RegExp(`^\\s*${w(name)}\\s*(?:,|[\\w.*\\[\\]])`) : new RegExp(`^\\s*(?:[\\w.]+\\s+)*${w(name)}\\s*(?:=|;|,|\\{|$)`);
  const member = new RegExp(`\\.\\s*${w(name)}\\b`), out: [number, number][] = [];
  for (const c of syms.filter((s) => s.kind === "class")) {
    const body = lines.slice(c.start - 1, c.end), decl = body.findIndex((l, i) => field.test(l) && !syms.some((m) => (m.kind === "fn" || m.kind === "method") && c.start + i >= m.start && c.start + i <= m.end));
    if (decl < 0) continue;
    if (PY.has(ext) || GO.has(ext)) {
      out.push([c.start + decl, c.start + decl]);
      lines.forEach((l, i) => { if (member.test(l)) out.push([i + 1, i + 1]); });
    } else out.push([c.start, c.end]);
  }
  return out;
}
