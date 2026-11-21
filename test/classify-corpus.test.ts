import { test, expect } from "bun:test";
import { classify } from "../src/lane/classify.ts";
import { DEV, HOLDOUT, HOLDOUT2, HOLDOUT3 } from "./fixtures/lane-corpus.ts";

const score = (rows: [string, string][]) => {
  const misses = rows.filter(([g, want]) => classify(g) !== want).map(([g, want]) => `${g} → ${classify(g)} (want ${want})`);
  return { acc: 1 - misses.length / rows.length, misses };
};

test("corpus sizes", () => {
  expect(DEV.length + HOLDOUT.length).toBeGreaterThanOrEqual(300);
});

test("dev corpus accuracy", () => {
  const { acc, misses } = score(DEV);
  if (misses.length) console.log(`dev misses (${(acc * 100).toFixed(1)}%):\n  ${misses.join("\n  ")}`);
  expect(acc).toBeGreaterThanOrEqual(0.95);
});

test("holdout corpus accuracy", () => {
  const { acc, misses } = score(HOLDOUT);
  console.log(`holdout accuracy ${(acc * 100).toFixed(1)}% (${HOLDOUT.length - misses.length}/${HOLDOUT.length})\n  ${misses.join("\n  ")}`);
  expect(acc).toBeGreaterThanOrEqual(0.7);
});

test("round 3 holdout accuracy", () => {
  const { acc, misses } = score(HOLDOUT2);
  console.log(`round 3 accuracy ${(acc * 100).toFixed(1)}% (${HOLDOUT2.length - misses.length}/${HOLDOUT2.length})\n  ${misses.join("\n  ")}`);
  expect(acc).toBeGreaterThanOrEqual(0.8);
});

test("fresh task-shaped holdout accuracy", () => {
  const { acc, misses } = score(HOLDOUT3);
  console.log(`fresh holdout accuracy ${(acc * 100).toFixed(1)}% (${HOLDOUT3.length - misses.length}/${HOLDOUT3.length})\n  ${misses.join("\n  ")}`);
  expect(acc).toBeGreaterThanOrEqual(0.95);
});
