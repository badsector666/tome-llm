import { describe, test, expect } from "bun:test";
import { writeFileSync } from "fs";
import { join } from "path";
import { extractSymbols } from "../src/extract/symbols.ts";
import { init } from "../src/snapshot/init.ts";
import { update } from "../src/snapshot/update.ts";
import { sliceSymbol } from "../src/core/slice.ts";
import { editSymbol } from "../src/edit/edit.ts";
import { withProject } from "./helpers.ts";

const SRC = `function pick(a: number) {
  return a;
}
function pick(b: string) {
  return b;
}
`;

describe("overload keys", () => {
  test("same-named declarations get stable #n keys in source order", () => {
    expect(extractSymbols("o.ts", SRC).map((s) => s.name)).toEqual(["pick", "pick#2"]);
  });

  test("class overload signatures are indexed too", () => {
    const src = `class C {
  go(a: string): void;
  go(a: number): void;
  go(a: any) {}
}
`;
    expect(extractSymbols("c.ts", src).map((s) => s.name)).toEqual(["C", "C.go", "C.go#2", "C.go#3"]);
  });

  test("slice and edit address the second overload", () =>
    withProject({ "src/o.ts": SRC }, async (root) => {
      await init({ root });
      const first = sliceSymbol(root, "src/o.ts:pick", 200);
      const second = sliceSymbol(root, "src/o.ts:pick#2", 200);
      expect(first.text).toContain("return a;");
      expect(second.text).toContain("return b;");
      expect(sliceSymbol(root, "src/o.ts:pick#1", 200).text).toBe(first.text);
      const edited = editSymbol(root, "src/o.ts:pick#2", 'function pick(b: string) {\n  return b + "!";\n}', second.hash);
      expect(edited.ok).toBe(true);
      expect(sliceSymbol(root, "src/o.ts:pick#2", 200).text).toContain('return b + "!"');
    }));

  test("keys are deterministic across init and update", () =>
    withProject({ "src/o.ts": SRC }, async (root) => {
      const names = (s: { symbols: Record<string, { name: string }> }) => Object.values(s.symbols).map((v) => v.name).sort();
      expect(names(await init({ root }))).toEqual(["pick", "pick#2"]);
      expect(names((await update({ root })).snap)).toEqual(["pick", "pick#2"]);
      writeFileSync(join(root, "src/o.ts"), SRC + "function pick(c: boolean) {\n  return c;\n}\n");
      expect(names((await update({ root })).snap)).toEqual(["pick", "pick#2", "pick#3"]);
      writeFileSync(join(root, "src/o.ts"), SRC);
      expect(names((await update({ root })).snap)).toEqual(["pick", "pick#2"]);
    }));
});
