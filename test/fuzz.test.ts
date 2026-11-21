import { test, expect } from "bun:test";
import { fuzz } from "../bench/fuzz/run.ts";
import { rng } from "../bench/fuzz/rng.ts";
import { mutate, KINDS } from "../bench/fuzz/mutate.ts";

test("seeded PRNG is reproducible", () => {
  const a = rng(5), b = rng(5);
  expect([a.next(), a.next(), a.int(100)]).toEqual([b.next(), b.next(), b.int(100)]);
});

test("every mutation kind changes a body, except the control", () => {
  const r = rng(1), body = 'function f(a) {\n  const s = "x";\n  return (a + 1) * [2][0];\n}';
  for (const k of KINDS) expect(mutate(body, k, r) === body).toBe(k === "none");
});

const OPS = Number(process.env.TOME_FUZZ_OPS ?? 500);
test.skipIf(process.env.TOME_FAST === "1")(`fuzz: no contract violation in ${OPS} random operations on real code in 5 languages`, async () => {
  const rep = await fuzz(OPS, 3);
  if (rep.violations.length) console.log(rep.violations.join("\n"));
  expect(rep.violations).toEqual([]);
  expect(Object.keys(rep.byOp).sort()).toEqual(["batch", "delete", "edit", "hook", "insert", "rename", "replace"]);
}, 300_000);
