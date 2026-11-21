import { describe, test, expect } from "bun:test";
import { extractSymbolsFor, extractImportsFor, languageOf } from "../src/extract/lang.ts";
import { maskWith } from "../src/extract/gen/mask.ts";
import { IMPORTS } from "../src/extract/gen/imports.ts";


const sym = (path: string, src: string) => extractSymbolsFor(path, src).map((s) => `${s.kind}:${s.name}@${s.start}-${s.end}`);

describe("language extractors (no external tool)", () => {
  test("Go: grouped consts/types, methods by receiver (generics too), interface methods", () => {
    const src = "package x\n\nconst (\n\tA = 1\n\tB\n)\n\ntype Pair[K any] struct{ k K }\n\ntype Reader interface {\n\tRead(p []byte) (int, error)\n}\n\nfunc (p *Pair[K]) Key() K { return p.k }\nfunc New() {}\n";
    expect(sym("a.go", src)).toEqual(["const:A@4-4", "const:B@5-5", "class:Pair@8-8", "class:Reader@10-12", "method:Reader.Read@11-11", "method:Pair.Key@14-14", "fn:New@15-15"]);
  });
  test("Rust: impl owners, trait methods, modules transparent, where-clauses, raw strings do not desync", () => {
    const src = 'pub const N: usize = 3;\nmod m {\n    pub struct S;\n    impl<T: Clone> Tr for S<T>\n    where\n        T: Copy,\n    {\n        fn go(&self) {}\n    }\n}\nfn raw() { let _ = r"a\\"; }\nfn after() {}\n';
    expect(sym("a.rs", src)).toEqual(["const:N@1-1", "class:S@3-3", "method:S.go@8-8", "fn:raw@11-11", "fn:after@12-12"]);
  });
  test("Java: annotations on their own line, multi-line headers, enum constants, static final fields", () => {
    const src = "public class A\n    extends B\n    implements C {\n  public static final int X = 1,\n      Y = 2;\n  @Override\n  public void run() {}\n  enum E { P, Q(1) }\n}\n";
    expect(sym("A.java", src)).toEqual(["class:A@1-9", "const:A.X@4-5", "const:A.Y@5-5", "method:A.run@7-7", "class:A.E@8-8", "const:A.E.P@8-8", "const:A.E.Q@8-8"]);
  });
  test("PHP: attributes, Allman braces, enum cases, constants; namespaces are transparent", () => {
    const src = "<?php\nnamespace App;\n#[Attr]\nfinal class A\n{\n    public const X = 1;\n    #[Route('/x')]\n    public function f(\n        #[Sens] string $a,\n    ): void\n    {\n    }\n}\nenum S { case On; }\n";
    expect(sym("a.php", src)).toEqual(["class:A@4-13", "const:A.X@6-6", "method:A.f@8-12", "class:S@14-14", "const:S.On@14-14"]);
  });
  test("Ruby: heredocs, regex literals and modifier-ifs never unbalance end", () => {
    const src = "module M\n  class C < B\n    def a\n      <<-T\n      def fake\n      T\n      x = 1 if y\n    end\n    def b = 1\n    def c(s) = s =~ /class\\/end/\n    def d; end\n  end\nend\n";
    expect(sym("a.rb", src)).toEqual(["class:M@1-13", "class:M.C@2-12", "method:M.C.a@3-8", "method:M.C.b@9-9", "method:M.C.c@10-10", "method:M.C.d@11-11"]);
  });
  test("C/C++: typedef tails, prototypes, macros, attributes, class members, out-of-line methods", () => {
    const src = "#define MAX 3\ntypedef struct node { int v; } node_t;\nenum { RED, GREEN };\nint add(int a, int b);\nclass Foo : public Bar {\npublic:\n  Foo();\n  void run() const;\n};\nvoid Foo::run() const {\n}\n";
    expect(sym("a.cpp", src)).toEqual(["const:MAX@1-1", "class:node@2-2", "type:node_t@2-2", "const:RED@3-3", "const:GREEN@3-3", "fn:add@4-4", "class:Foo@5-9", "method:Foo.Foo@7-7", "method:Foo.run@8-8", "method:Foo.run@10-11"]);
  });
  test("C#, Kotlin, Swift: types, members, constants", () => {
    expect(sym("A.cs", "namespace N\n{\n  public class A\n  {\n    public const int X = 1;\n    public int P { get; set; }\n    public void M() {}\n  }\n}\n")).toEqual(["class:A@3-8", "const:A.X@5-5", "method:A.P@6-6", "method:A.M@7-7"]);
    expect(sym("a.kt", "package p\nimport a.b.*\nconst val K = 1\nclass A {\n  companion object { fun make() = A() }\n  fun go(): Int = 1\n}\nfun String.ext() {}\n")).toEqual(["const:K@3-3", "class:A@4-7", "method:A.make@5-5", "method:A.go@6-6", "fn:ext@8-8"]);
    expect(sym("a.swift", "struct S {\n  func f() {}\n}\nextension S {\n  func g() {}\n}\nenum E { case a, b(Int) }\n")).toEqual(["class:S@1-3", "method:S.f@2-2", "method:S.g@5-5", "class:E@7-7", "const:E.a@7-7", "const:E.b@7-7"]);
  });
  test("annotated one-liners stay declarations (Java, Kotlin, Swift)", () => {
    expect(sym("A.java", "class A {\n  @Override public void run() {}\n}\n")).toContain("method:A.run@2-2");
    expect(sym("a.swift", "@_spi(X) public final class W: R {\n  func f() {}\n}\n")).toContain("class:W@1-3");
  });
  test("#if branches that unbalance braces keep one branch (C#, C)", () => {
    const src = "class A {\n  void f() {\n#if X\n    if (a) {\n#else\n    if (b) {\n#endif\n      g();\n    }\n  }\n  void h() {}\n}\n";
    expect(sym("A.cs", src)).toEqual(["class:A@1-12", "method:A.f@2-10", "method:A.h@11-11"]);
  });
  test("masker: Rust lifetimes are not strings, C# verbatim quotes double, nested Swift comments nest", () => {
    expect(maskWith("fn f<'a>(x: &'a str) -> char { 'x' }", { line: ["//"], quotes: "'", charLit: true })[0]).toBe("fn f<'a>(x: &'a str) -> char { ' ' }");
    expect(maskWith('a @"x ""y"" z" b', { line: [], quotes: '"', multi: ['@"'], multiClose: { '@"': '"' }, doubleClose: true })[0]).toBe('a @"         " b');
    expect(maskWith("a /* b /* c */ d */ e", { line: [], block: [["/*", "*/"]], nest: true, quotes: '"' })[0].trim()).toBe("a                   e");
  });
  test("additional languages are registered and extract their declarations", () => {
    const cases: [string, string, string[]][] = [
      ["a.scala", "class A { def run(x: Int): Int = x + 1 }\nobject B { val k = 2 }\n", ["class:A", "method:A.run", "class:B"]],
      ["a.dart", "class A { void run() {} }\nint top() => 1;\n", ["class:A", "method:A.run", "fn:top"]],
      ["a.lua", "function M.run(x) return x end\nlocal function helper() end\n", ["method:M.run", "fn:helper"]],
      ["a.sh", "run() { echo hi; }\nreadonly LIMIT=3\n", ["fn:run", "const:LIMIT"]],
      ["a.zig", "pub fn main() void {}\npub const MAX: usize = 3;\n", ["fn:main", "const:MAX"]],
      ["a.ex", "defmodule App do\n  def run(x), do: x\nend\n", ["class:App", "method:App.run"]],
      ["a.hs", "module Main where\nfoo :: Int -> Int\nfoo x = x\n", ["class:Main", "fn:foo"]],
      ["a.jl", "module App\nfunction run(x)\n  x\nend\nend\n", ["class:App", "fn:run"]],
      ["a.sql", "CREATE TABLE users (id INT);\n", ["class:users"]],
      ["a.proto", "message User { string name = 1; }\n", ["class:User"]],
    ];
    for (const [path, src, want] of cases) {
      const got = sym(path, src);
      for (const w of want) expect(got.some((s) => s.startsWith(w + "@")), `${path} missing ${w}: ${got.join(",")}`).toBe(true);
    }
  });
  test("masker: Ruby percent literals hide fake declarations", () => {
    const cfg = { line: ["#"], quotes: '"\'`', percent: true };
    expect(maskWith("words = %w[class def end]", cfg)[0]).toBe("words = %w[" + " ".repeat("class def end".length) + "]");
    expect(maskWith("x = %q{class A}", cfg)[0]).toBe("x = %q{" + " ".repeat("class A".length) + "}");
    expect(sym("x.rb", "a = %w[def fake]\ndef real; end\n")).toEqual(["fn:real@2-2"]);
  });
});

describe("native import edges", () => {
  const snap = (files: string[]) => ({ tree: Object.fromEntries(files.map((f) => [f, { kind: "file" }])) }) as any;
  test("Java dotted imports resolve to files, wildcard and external ones do not", () => {
    const s = snap(["src/a/b/C.java", "src/x/Main.java"]);
    expect(extractImportsFor("x.java", "import a.b.C;\nimport static a.b.C.helper;\nimport a.b.*;\nimport java.util.List;\n")).toEqual(["a.b.C", "a.b.C.helper", "java.util.List"]);
    expect(IMPORTS.java.resolve(s, "src/x/Main.java", "a.b.C")).toBe("src/a/b/C.java");
    expect(IMPORTS.java.resolve(s, "src/x/Main.java", "a.b.C.helper")).toBe("src/a/b/C.java");
    expect(IMPORTS.java.resolve(s, "src/x/Main.java", "java.util.List")).toBeNull();
  });
  test("Go packages resolve by import-path suffix; Rust mod/use resolve by module layout; Ruby require_relative", () => {
    expect(IMPORTS.go.resolve(snap(["pkg/util/util.go", "pkg/util/b.go", "main.go"]), "main.go", "github.com/me/app/pkg/util")).toBe("pkg/util/util.go");
    const r = snap(["src/lib.rs", "src/a.rs", "src/a/b.rs", "src/main.rs"]);
    expect(IMPORTS.rust.resolve(r, "src/lib.rs", "mod:a")).toBe("src/a.rs");
    expect(IMPORTS.rust.resolve(r, "src/a.rs", "use:crate::a::b::Thing")).toBe("src/a/b.rs");
    expect(IMPORTS.ruby.resolve(snap(["lib/a.rb", "lib/b.rb"]), "lib/a.rb", "./b")).toBe("lib/b.rb");
  });
  test("C# using and Swift import resolve namespaces/modules to local files", () => {
    const cs = "using System;\nglobal using MyApp.Services;\nusing static MyApp.Services.Token;\nusing Alias = MyApp.Models.User;\n";
    expect(extractImportsFor("x.cs", cs)).toEqual(["System", "MyApp.Services", "MyApp.Services.Token", "MyApp.Models.User"]);
    const csSnap = snap(["src/MyApp/Services/Token.cs", "src/MyApp/Models/User.cs", "src/Program.cs"]);
    expect(IMPORTS.csharp.resolve(csSnap, "src/Program.cs", "MyApp.Services.Token")).toBe("src/MyApp/Services/Token.cs");
    expect(IMPORTS.csharp.resolve(csSnap, "src/Program.cs", "MyApp.Models.User")).toBe("src/MyApp/Models/User.cs");
    expect(IMPORTS.csharp.resolve(csSnap, "src/Program.cs", "System")).toBeNull();

    const sw = "import Foundation\nimport MyKit\nimport typealias MyKit.Types.ID\n";
    expect(extractImportsFor("x.swift", sw)).toEqual(["Foundation", "MyKit", "MyKit.Types.ID"]);
    const swSnap = snap(["Sources/MyKit/ID.swift", "Sources/App/main.swift"]);
    expect(IMPORTS.swift.resolve(swSnap, "Sources/App/main.swift", "MyKit.Types.ID")).toBe("Sources/MyKit/ID.swift");
    expect(IMPORTS.swift.resolve(swSnap, "Sources/App/main.swift", "Foundation")).toBeNull();
  });
});

describe("hostile input never throws, hangs or yields invalid ranges", () => {
  const EXT = [".go", ".rs", ".java", ".php", ".rb", ".c", ".cpp", ".cs", ".kt", ".swift"];
  const rnd = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const alphabet = ["{", "}", "(", ")", "[", "]", "\"", "'", "`", "/*", "*/", "//", "#", "<<", "<<<EOT", "\n", " ", "class A", "fn x", "def y", "func z", "function f", "enum E", "end", "do", "if", "@", "=", ";", ",", "::", "->", "r#\"", "@\"", "\\"];
  const cases: [string, (r: () => number) => string][] = [
    ["empty", () => ""],
    ["one huge line", () => "{(".repeat(30_000)],
    ["deep nesting", () => "class A {\n".repeat(3000) + "}\n".repeat(1500)],
    ["unclosed string/comment", () => 'class A { "' + "x".repeat(50_000) + "\n/* " + "y".repeat(50_000)],
    ["binary junk", (r) => Array.from({ length: 20_000 }, () => String.fromCharCode(Math.floor(r() * 256))).join("")],
    ["random tokens", (r) => Array.from({ length: 6000 }, () => alphabet[Math.floor(r() * alphabet.length)]).join(" ")],
  ];
  for (const ext of EXT) {
    test(`${ext}: ${cases.length} hostile shapes`, () => {
      for (const [name, make] of cases) {
        const src = make(rnd(7));
        const t = performance.now();
        const syms = extractSymbolsFor("x" + ext, src);
        const lines = src.split("\n").length;
        expect(performance.now() - t, `${ext} ${name} too slow`).toBeLessThan(3000);
        for (const s of syms) { expect(s.start).toBeGreaterThanOrEqual(1); expect(s.end).toBeGreaterThanOrEqual(s.start); expect(s.end).toBeLessThanOrEqual(lines); }
      }
    });
  }
});
