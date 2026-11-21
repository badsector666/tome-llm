import { describe, test, expect } from "bun:test";
import { extractSymbolsFor } from "../src/extract/lang.ts";

const sym = (path: string, src: string) => extractSymbolsFor(path, src).map((s) => `${s.kind}:${s.name}@${s.start}-${s.end}`);

describe("Kotlin expression bodies", () => {
  test("multi-line expression body ends on its last line, not the first closing brace", () => {
    const src = "fun f(x: Int) = try {\n  a(x)\n} catch (e: Exception) {\n  b(e)\n}\nfun after() {}\n";
    expect(sym("x.kt", src)).toEqual(["fn:f@1-5", "fn:after@6-6"]);
  });

  test("single-line expression body still ends on its own line", () => {
    const src = "fun one(): Int = 1\nfun two(): Int = 2\n";
    expect(sym("x.kt", src)).toEqual(["fn:one@1-1", "fn:two@2-2"]);
  });
});
