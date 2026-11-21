import { describe, test, expect } from "bun:test";
import { readFileSync } from "fs";
import { join } from "path";
import { shadowRanges } from "../src/ops/shadow.ts";
import { maskedLinesFor } from "../src/extract/lang.ts";
import { renameSymbol } from "../src/ops/rename.ts";
import { scanRefs } from "../src/ops/refs.ts";
import { init } from "../src/snapshot/init.ts";
import { withProject } from "./helpers.ts";

const ranges = (path: string, text: string, name: string) => shadowRanges(path, text, maskedLinesFor(path, text) ?? text.split("\n"), name);

describe("shadowRanges", () => {
  test("JS: parameter, local const, catch, destructured parameter, arrow param", () => {
    const t = [
      "export function a(count) {", "  return count + 1;", "}",
      "export function b() {", "  const count = 2;", "  return count;", "}",
      "export function c() {", "  try { run(); } catch (count) { return count; }", "}",
      "export function d({ count, other }) {", "  return count;", "}",
      "export const e = count => count * 2;",
      "export function f() {", "  return count;", "}",
    ].join("\n");
    expect(ranges("x.ts", t, "count")).toEqual([[1, 3], [4, 7], [8, 10], [11, 13], [14, 14]]);
  });
  test("a type annotation or default value named like the symbol is not a shadow", () => {
    const t = ["export function g(u: User, v = User) {", "  return u;", "}", "export function h(opts: { User: string }) {", "  return opts;", "}"].join("\n");
    expect(ranges("x.ts", t, "User")).toEqual([]);
  });
  test("the definition's own range is never a shadow", () => {
    const t = "export function fact(n) {\n  return n < 2 ? 1 : n * fact(n - 1);\n}\n";
    expect(ranges("x.ts", t, "fact")).toEqual([]);
  });
  test("Python: parameter, assignment, for target, global exempts", () => {
    const t = ["def a(items, name):", "    return name", "", "def b():", "    name = 1", "    return name", "", "def c():", "    for name in range(3):", "        pass", "", "def d():", "    global name", "    name = 2", ""].join("\n");
    expect(ranges("x.py", t, "name")).toEqual([[1, 2], [4, 6], [8, 10]]);
  });
  test("Java: typed parameter and local declaration; type-only use is not a shadow", () => {
    const t = ["class K {", "  void a(String id, int total) {", "    use(total);", "  }", "  void b(Order o) {", "    use(o);", "  }", "}"].join("\n");
    expect(ranges("K.java", t, "total").length).toBe(1);
    expect(ranges("K.java", t, "Order")).toEqual([]);
  });
});

describe("rename respects local scopes", () => {
  const SRC = [
    "export function total(items) {", "  return items.length;", "}",
    "export function show(total) {", "  return total + 1;", "}",
    "export function other() {", "  const total = 5;", "  return total;", "}",
    "export function use(xs) {", "  return total(xs);", "}", "",
  ].join("\n");
  test("only the real uses change; locals are reported and left alone", () => withProject({ "src/m.ts": SRC }, async (root) => {
    await init({ root });
    const f = scanRefs(root, "total")![0];
    expect(f.shadowed).toBeGreaterThan(0);
    const r = renameSymbol(root, "total", "sum", true);
    expect(r.ok).toBe(true);
    expect(r.text).toContain("their own total left alone");
    const out = readFileSync(join(root, "src/m.ts"), "utf8");
    expect(out).toContain("export function sum(items)");
    expect(out).toContain("return sum(xs)");
    expect(out).toContain("export function show(total)");
    expect(out).toContain("const total = 5");
    expect(renameSymbol(root, "sum", "total2", true, true).ok).toBe(true); // --all ignores scopes
  }));
  test("Ruby: strings and comments are masked now", () => withProject({ "lib/a.rb": 'def compute(x)\n  x\nend\n# compute is great\nputs "compute"\nvalue = compute(1)\n' }, async (root) => {
    await init({ root });
    expect(renameSymbol(root, "compute", "calc", true).ok).toBe(true);
    const rb = readFileSync(join(root, "lib/a.rb"), "utf8");
    expect(rb).toContain("def calc(x)");
    expect(rb).toContain("value = calc(1)");
    expect(rb).toContain('puts "compute"');
    expect(rb).toContain("# compute is great");
  }));
});

describe("block scope (JS/TS)", () => {
  test("a block-local const shadows only its block", () => {
    const t = ["export function a() {", "  if (x) {", "    const count = 1;", "    use(count);", "  }", "  return count;", "}"].join("\n");
    expect(ranges("x.ts", t, "count")).toEqual([[2, 5]]);
  });
  test("an inner arrow parameter shadows only the arrow", () => {
    const t = ["export function a(items) {", "  const t = items.map((count) => count * 2);", "  return count + t.length;", "}"].join("\n");
    expect(ranges("x.ts", t, "count")).toEqual([[2, 2]]);
  });
  test("a multi-line arrow block", () => {
    const t = ["export function a(items) {", "  items.forEach(count => {", "    log(count);", "  });", "  return count;", "}"].join("\n");
    expect(ranges("x.ts", t, "count")).toEqual([[2, 4]]);
  });
  test("var and catch stay function-wide", () => {
    const t = ["export function a() {", "  if (x) { var count = 1; }", "  return count;", "}"].join("\n");
    expect(ranges("x.ts", t, "count")).toEqual([[1, 4]]);
  });
});

describe("block scope (Java/C#/Go)", () => {
  test("Java: a block-local int shadows only its block", () => {
    const t = ["class K {", "  static int total() { return 1; }", "  void a() {", "    if (flag) {", "      int total = 2;", "      use(total);", "    }", "    return total();", "  }", "}"].join("\n");
    expect(ranges("K.java", t, "total")).toEqual([[4, 7]]);
  });
  test("C#: var is block-scoped, not hoisted", () => {
    const t = ["class K {", "  static int total() { return 1; }", "  void A() {", "    if (flag) {", "      var total = 2;", "      Use(total);", "    }", "    return total();", "  }", "}"].join("\n");
    expect(ranges("K.cs", t, "total")).toEqual([[4, 7]]);
  });
  test("Go: := and var narrow to their block", () => {
    const t = ["package p", "func total() int { return 1 }", "func a() int {", "  if flag {", "    total := 2", "    return total", "  }", "  if other {", "    var total = 3", "    return total", "  }", "  return total()", "}"].join("\n");
    expect(ranges("x.go", t, "total")).toEqual([[4, 7], [8, 11]]);
  });
  test("a header declaration also covers the else branch / loop body", () => {
    const go = ["package p", "func total() int { return 1 }", "func a() int {", "  if total := f(); total > 0 {", "    return total", "  } else {", "    return total", "  }", "}"].join("\n");
    expect(ranges("x.go", go, "total")).toEqual([[3, 9]]);
    const java = ["class K {", "  static int total() { return 1; }", "  void a() {", "    for (int total = 0; total < 3; total++) {", "      use(total);", "    }", "    return total();", "  }", "}"].join("\n");
    expect(ranges("K.java", java, "total")).toEqual([[3, 8]]);
  });
});

describe("block scope (Python)", () => {
  test("a nested def's local shadows only that def", () => {
    const t = ["def total():", "    return 1", "", "def outer():", "    x = total()", "    def inner():", "        total = 2", "        return total", "    return x + total()"].join("\n");
    expect(ranges("x.py", t, "total")).toEqual([[6, 8]]);
  });
  test("lambda and comprehension targets stay in their expression", () => {
    const t = ["def outer(items):", "    f = lambda total: total + 1", "    xs = [total for total in items]", "    return total"].join("\n");
    expect(ranges("x.py", t, "total")).toEqual([[2, 2], [3, 3]]);
  });
  test("an if-block assignment is still function-wide", () => {
    const t = ["def outer():", "    if flag:", "        total = 2", "    return total"].join("\n");
    expect(ranges("x.py", t, "total")).toEqual([[1, 4]]);
  });
});

describe("class fields", () => {
  test("Java: a field hides uses across the class", () => {
    const t = ["class K {", "  int total;", "  int read() { return total; }", "}", "int total() { return 1; }"].join("\n");
    expect(ranges("K.java", t, "total")).toEqual([[1, 4]]);
  });
  test("C#: a field hides uses across the class", () => {
    const t = ["class K {", "  private int total;", "  int Read() => total;", "}"].join("\n");
    expect(ranges("K.cs", t, "total")).toEqual([[1, 4]]);
  });
  test("Python: a class field hides self.total, not a bare global", () => {
    const t = ["def total():", "    return 1", "class K:", "    total = 2", "    def read(self):", "        return self.total", "    def other(self):", "        return total()"].join("\n");
    expect(ranges("x.py", t, "total")).toEqual([[4, 4], [6, 6]]);
  });
  test("Go: a struct field hides selector uses", () => {
    const t = ["package p", "func total() int { return 1 }", "type K struct {", "  total int", "}", "func (k K) read() int { return k.total }", "func read() int { return total() }"].join("\n");
    expect(ranges("x.go", t, "total")).toEqual([[4, 4], [6, 6]]);
  });
});

describe("rename respects nested scopes", () => {
  const PY = ["def total():", "    return 1", "", "def outer():", "    x = total()", "    def inner():", "        total = 2", "        return total", "    return x + total()"].join("\n");
  const JAVA = ["class K {", "  static int total() { return 1; }", "  void a() {", "    if (flag) {", "      int total = 2;", "      use(total);", "    }", "    return total();", "  }", "}"].join("\n");
  test("Python: the outer function's uses change, the nested def's do not", () => withProject({ "svc/x.py": PY }, async (root) => {
    await init({ root });
    expect(renameSymbol(root, "total", "sum", true).ok).toBe(true);
    const out = readFileSync(join(root, "svc/x.py"), "utf8");
    expect(out).toContain("def sum():");
    expect(out).toContain("x = sum()");
    expect(out).toContain("return x + sum()");
    expect(out).toContain("total = 2");
    expect(out).toContain("return total");
  }));
  test("Java: a block-local shadow leaves the outer call renameable", () => withProject({ "src/K.java": JAVA }, async (root) => {
    await init({ root });
    expect(renameSymbol(root, "total", "sum", true).ok).toBe(true);
    const out = readFileSync(join(root, "src/K.java"), "utf8");
    expect(out).toContain("static int sum()");
    expect(out).toContain("return sum();");
    expect(out).toContain("int total = 2");
    expect(out).toContain("use(total)");
  }));
});
