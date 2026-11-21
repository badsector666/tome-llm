import { describe, test, expect } from "bun:test";
import { syntaxError } from "../src/edit/syntax.ts";
import { refuse } from "../src/edit/guard.ts";
import { treeSyntaxError } from "../src/edit/syntax-tree.ts";

describe("syntax guard", () => {
  test("valid and invalid TS", () => {
    expect(syntaxError("a.ts", "export const a = 1;\n")).toBeNull();
    expect(syntaxError("a.ts", "export const a = ;\n")).not.toBeNull();
  });
  test("python", () => {
    expect(syntaxError("a.py", "x = 1\n")).toBeNull();
    expect(syntaxError("a.py", "def f(:\n")).not.toBeNull();
  });
  test("unknown language gives no opinion", () => {
    expect(syntaxError("a.zig", "garbage ((")).toBeNull();
  });
  test("refuses a junk line that balances", () => {
    const before = "export function f() {\n  return 1;\n}\n";
    expect(refuse("a.ts", before, "export function f() {\n  return 1;\n  @@ junk\n}\n")).toMatch(/syntax error/);
    expect(refuse("a.ts", before, "export function f() {\n  return 2;\n}\n")).toBeNull();
  });
  test("never blocks a file that was already broken", () => {
    const broken = "export const a = ;\n";
    expect(refuse("a.ts", broken, "export const a = ;\nexport const b = 1;\n")).toBeNull();
  });
});

/** tree-sitter bindings are optional; when absent the guard gives no opinion and these skip. */
const hasTree = treeSyntaxError("A.cs", "class A { void f() { return 1 2; } }") !== null;

describe("parser-backed guard (C#, Kotlin, Swift)", () => {
  test.skipIf(!hasTree)("detects a syntax error in each language", () => {
    expect(treeSyntaxError("A.cs", "public class A { public void f() { return; } }")).toBeNull();
    expect(treeSyntaxError("A.cs", "public class A { public void f() { return 1 2; } }")).not.toBeNull();
    expect(treeSyntaxError("A.kt", "class A { fun f() { return 1 } }")).toBeNull();
    expect(treeSyntaxError("A.kt", "class A { fun f() { return 1 +* ; } }")).not.toBeNull();
    expect(treeSyntaxError("A.swift", "class A { func f() {} }")).toBeNull();
    expect(treeSyntaxError("A.swift", "class A { func f() { +* ; } }")).not.toBeNull();
  });
  test.skipIf(!hasTree)("refuses an edit that breaks a file which parsed before", () => {
    const before = "public class A { public void f() { return; } }";
    expect(refuse("A.cs", before, "public class A { public void f() { return 1 2; } }")).toMatch(/syntax error/);
    expect(refuse("A.cs", before, "public class A { public void f() { return 2; } }")).toBeNull();
  });
});

/** These tests need the real compiler on PATH. Without it the guard correctly gives no opinion (see the last test), so the compiler-backed checks skip instead of failing. */
const has = (cmd: string) => Bun.which(cmd) !== null;
const cc = has("gcc");

describe("compiler front-end guard", () => {
  const J = "public class A {\n  int f() {\n    return 1;\n  }\n}\n";
  test.skipIf(!has("javac"))("java junk line refused, good edit passes", () => {
    expect(refuse("A.java", J, J.replace("return 1;", "return 1;\n    @@ junk"))).toMatch(/syntax/);
    expect(refuse("A.java", J, J.replace("return 1;", "return 2;"))).toBeNull();
  });
  test("java semantic error is not a syntax error", () => {
    expect(refuse("A.java", J, J.replace("return 1;", "return nope;"))).toBeNull();
  });
  test.skipIf(!cc)("c", () => {
    const c = "int f(void) {\n  return 1;\n}\n";
    expect(refuse("a.c", c, c.replace("return 1;", "return 1 2;"))).toMatch(/syntax/);
    expect(refuse("a.c", c, c.replace("1", "2"))).toBeNull();
  });
  test.skipIf(!has("rustc"))("rust", () => {
    const r = "pub fn f() -> i32 {\n    1\n}\n";
    expect(refuse("a.rs", r, r.replace("    1", "    1 +* ;"))).toMatch(/syntax/);
  });
  test.skipIf(!has("php"))("php", () => {
    const p = "<?php\nfunction f() {\n  return 1;\n}\n";
    expect(refuse("a.php", p, p.replace("return 1;", "return 1 2;"))).toMatch(/syntax/);
    expect(refuse("a.php", p, p.replace("1", "2"))).toBeNull();
  });
  test.skipIf(has("javac") && has("rustc") && has("php"))("a missing compiler means no opinion, never an error or a block", () => {
    if (!has("javac")) expect(refuse("A.java", J, J.replace("return 1;", "return 1;\n    @@ junk"))).toBeNull();
    if (!has("rustc")) expect(refuse("a.rs", "pub fn f() {}\n", "pub fn f() { +* ; }\n")).toBeNull();
    if (!has("php")) expect(refuse("a.php", "<?php\n", "<?php\nreturn 1 2;\n")).toBeNull();
  });
});
