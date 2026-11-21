/**
 * Round 2 — hostile source. Invariants for ANY input: extraction never throws, never hangs (hard timeout),
 * every range is 1 ≤ start ≤ end ≤ lines, names are unique, signatures are bounded.
 * Each case runs in a child process so a hang cannot take the harness down.
 */
import { spawnSync } from "child_process";
import path from "path";
import { REPO, Report, timeLimit } from "./lib.mjs";

const CASES = {
  "unterminated string": () => `export function a() {\n  const s = "never closed;\n}\nexport function b() {}\n`,
  "unterminated template": () => "export function a() {\n  const s = `open ${x}\n}\nexport function b() {}\n",
  "unterminated block comment": () => "export function a() {}\n/* never closed\nexport function b() {}\n",
  "stray closing braces first": () => "}}}}}\nexport function a() {}\n}\nexport class K { m() {} }\n",
  "unbalanced open braces": () => "export function a() {\n".repeat(200) + "export function z() {}\n",
  "1MB minified single line": () => Array.from({ length: 20000 }, (_, i) => `function f${i}(a,b){return a+b}`).join(";"),
  "200KB line of generics noise": () => "function f<" + "a".repeat(200000) + "(x) {}\n",
  "10k open parens": () => "const x = " + "(".repeat(10000) + "\nexport function after() {}\n",
  "deep nesting 5000": () => "function a(){".repeat(5000) + "}".repeat(5000) + "\nexport function b() {}\n",
  "100k lines": () => Array.from({ length: 100000 }, (_, i) => `export const c${i} = ${i};`).join("\n"),
  "20k functions": () => Array.from({ length: 20000 }, (_, i) => `export function f${i}(a: number) {\n  return a;\n}`).join("\n"),
  "huge class 5000 methods": () => "export class Big {\n" + Array.from({ length: 5000 }, (_, i) => `  m${i}() {\n    return ${i};\n  }`).join("\n") + "\n}\n",
  "CRLF endings": () => "export class A {\r\n  m() {\r\n    return 1;\r\n  }\r\n}\r\nexport function f() {\r\n}\r\n",
  "BOM + NUL bytes": () => "\uFEFFexport function a() {}\0\0\nexport function b() {\0}\n",
  "unicode identifiers": () => "export const café = (ñ) => ñ;\nexport function 変数(x) { return x; }\nclass Ünï { método() { return 1; } }\n",
  "line separators U+2028": () => "export function a() {\u2028 return 1;\u2029}\nexport function b() {}\n",
  "regex with quotes and slashes": () => "const r = /['\"`/]+/g;\nconst d = a / b / c;\nexport function after() {}\n",
  "regex catastrophic-ish": () => "const r = /" + "[".repeat(50000) + "/;\nexport function after() {}\n",
  "template nesting": () => "const t = `a ${`b ${`c ${x}`}`}`;\nexport function after() {}\n",
  "only punctuation": () => "{}()[];,.<>?:=!&|*+-/%^~".repeat(20000),
  "empty / whitespace": () => "",
  "decorators and overloads": () => "@Component({ selector: 'x' })\nexport class C {\n  @Input() a: string;\n  m(a: string): void;\n  m(a: number): void;\n  m(a: any) {}\n}\n",
  "jsx-ish": () => "export const App = () => <div className=\"a\">{items.map(i => <Item key={i} />)}</div>;\nexport function after() {}\n",
  "getter/setter pair + static block": () => "class K {\n  get v() { return 1; }\n  set v(x) {}\n  static { init(); }\n}\n",
  "20k UNCLOSED functions": () => Array.from({ length: 20000 }, (_, i) => `export function f${i}(a: number) {`).join("\n"),
  "50k UNCLOSED classes": () => Array.from({ length: 50000 }, (_, i) => `export class C${i} {`).join("\n"),
  "20k unclosed arrows": () => Array.from({ length: 20000 }, (_, i) => `const f${i} = (a) => {`).join("\n"),
  "1MB of slashes": () => "/".repeat(1000000),
  "1MB of backticks": () => "`".repeat(1000000),
  "1MB of quotes": () => "'\"".repeat(500000),
  "30k lines of open parens decl": () => Array.from({ length: 30000 }, (_, i) => `const f${i} = (a,`).join("\n"),
  "long union type, no semicolon": () => "export type U =\n" + Array.from({ length: 50000 }, (_, i) => `  | "v${i}"`).join("\n") + "\nexport function after() {}\n",
  "keyword-named members": () => "class K {\n  if() { return 1; }\n  function() { return 2; }\n  class() { return 3; }\n}\n",
};

const child = `
import { extractSymbols, extractImports } from ${JSON.stringify(path.join(REPO, "src/extract/symbols.ts"))};
import { compactSkeleton } from ${JSON.stringify(path.join(REPO, "src/extract/skeleton.ts"))};
const make = ${"(" + Object.entries(CASES).map(([k, f]) => JSON.stringify(k) + ":" + f.toString()).join(",").replace(/^/, "{").concat("})[process.argv[1]]")};
const src = make();
const t = performance.now();
const syms = extractSymbols("x.ts", src);
const imps = extractImports(src);
const sk = compactSkeleton("x.ts", src);
const lines = src.split("\\n").length;
const bad = [];
const names = new Set();
for (const s of syms) {
  if (!(s.start >= 1 && s.end >= s.start && s.end <= lines)) bad.push("range " + s.name + " " + s.start + "-" + s.end + " of " + lines);
  if (names.has(s.name)) bad.push("duplicate name " + s.name);
  names.add(s.name);
  if (s.sig.length > 120) bad.push("sig too long " + s.name);
}
console.log(JSON.stringify({ ms: Math.round(performance.now() - t), n: syms.length, imps: imps.length, bad: bad.slice(0, 3) }));
`;
const r = new Report("round 2: hostile source");
const LIMIT_MS = timeLimit(Number(process.env.TOME_STRESS_LIMIT_MS ?? 8000));
for (const name of Object.keys(CASES)) {
  const t0 = Date.now();
  const p = spawnSync(process.execPath, ["--input-type=module", "-e", child, name], { timeout: timeLimit(12000), encoding: "utf8", maxBuffer: 1 << 24 });
  const wall = Date.now() - t0;
  if (p.error || p.status !== 0) { r.check(false, `[${name}] ${p.error ? "HUNG (killed at timeout)" : "CRASHED"}`, (p.stderr || "").split("\n").find((l) => /Error|error/.test(l)) ?? ""); continue; }
  const out = JSON.parse(p.stdout.trim().split("\n").pop());
  r.check(out.bad.length === 0, `[${name}] invalid output`, out.bad.join("; "));
  r.check(out.ms <= LIMIT_MS, `[${name}] too slow`, `${out.ms}ms`);
  console.log(`  ${out.ms <= LIMIT_MS && !out.bad.length ? "ok " : "BAD"} ${name.padEnd(36)} ${String(out.ms).padStart(6)}ms  symbols=${out.n}`);
}
process.exit(r.done() ? 1 : 0);
