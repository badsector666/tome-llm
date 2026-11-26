import { describe, test, expect } from "bun:test";
import { extractSymbols, extractImports } from "../src/extract/symbols.ts";
import { compactSkeleton } from "../src/extract/skeleton.ts";
import { maskSource } from "../src/extract/mask.ts";
import { findEnd, workFor } from "../src/extract/range.ts";

/** Invariants for ANY input: no throw, valid ranges, unique names, bounded signatures, mask keeps columns. */
function check(src: string) {
  const srcLines = src.split("\n");
  const lines = srcLines.length;
  const syms = extractSymbols("x.ts", src);
  const names = new Set<string>();
  for (const s of syms) {
    // plain comparisons in the loop (thousands of symbols); one expect() on failure keeps the message useful
    if (!(s.start >= 1 && s.end >= s.start && s.end <= lines)) expect(`${s.name} ${s.start}-${s.end} of ${lines}`).toBe("a valid range");
    if (names.has(s.name)) expect(s.name).toBe("a unique name");
    names.add(s.name);
    if (s.sig.length > 120) expect(s.sig.length).toBeLessThanOrEqual(120);
  }
  extractImports(src);
  compactSkeleton("x.ts", src);
  const masked = maskSource(src);
  expect(masked.length).toBe(lines);
  for (let i = 0; i < masked.length; i++) if (masked[i].length !== srcLines[i].length) expect(masked[i].length).toBe(srcLines[i].length);
  return syms;
}

const MALFORMED: Record<string, string> = {
  "unterminated string": 'export function a() {\n  const s = "never closed;\n}\nexport function b() {}\n',
  "unterminated template": "export function a() {\n  const s = `open ${x}\n}\nexport function b() {}\n",
  "unterminated block comment": "export function a() {}\n/* never closed\nexport function b() {}\n",
  "stray closing braces": "}}}}}\nexport function a() {}\n}\nexport class K { m() {} }\n",
  "unbalanced open braces": "export function a() {\n".repeat(300) + "export function z() {}\n",
  "CRLF": "export class A {\r\n  m() {\r\n    return 1;\r\n  }\r\n}\r\n",
  "BOM and NULs": "\uFEFFexport function a() {}\0\0\nexport function b() {\0}\n",
  "unicode identifiers": "export const café = (ñ) => ñ;\nexport function 変数(x) { return x; }\n",
  "only punctuation": "{}()[];,.<>?:=!&|*+-/%^~".repeat(500),
  "regex with quotes and slashes": "const r = /['\"`/]+/g;\nconst d = a / b / c;\nexport function after() {}\n",
  "keyword-named members": "class K {\n  if() { return 1; }\n  function() { return 2; }\n  class() { return 3; }\n}\n",
  "empty": "",
};

describe("hostile source never breaks extraction", () => {
  for (const [name, src] of Object.entries(MALFORMED)) test(name, () => { check(src); });

  test("a regex literal containing // does not hide the block that follows (class scope survives)", () => {
    const src = "class C {\n  a() {\n    if (/\\//.test(x)) {\n      return 1;\n    }\n  }\n  b() {\n    return 2;\n  }\n}\n";
    expect(check(src).map((s) => s.name).sort()).toEqual(["C", "C.a", "C.b"]);
  });

  test("tens of thousands of unclosed declarations stay linear", () => {
    const t = performance.now();
    check(Array.from({ length: 20000 }, (_, i) => `export function f${i}(a: number) {`).join("\n"));
    expect(performance.now() - t).toBeLessThan(15000);
  });

  test("a single 600KB line of slashes and punctuation stays linear", () => {
    const t = performance.now();
    check("/".repeat(300000) + "{}()[];,.<>?:=!&|*+-%^~".repeat(13000));
    expect(performance.now() - t).toBeLessThan(5000);
  });

  test("once the work allowance is spent, end-line scans fall back instead of scanning on", () => {
    const masked = Array.from({ length: 200 }, () => "function f() {");
    const work = { left: 0 };
    expect(findEnd(masked, 0, undefined, work)).toBe(40); // from + 40: the heuristic fallback
    expect(workFor(10).left).toBeGreaterThanOrEqual(2_000_000);
    expect(workFor(10_000_000).left).toBe(160_000_000);
  });
});
