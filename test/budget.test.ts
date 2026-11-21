import { describe, test, expect } from "bun:test";
import { init } from "../src/snapshot/init.ts";
import { materialize } from "../src/core/focus.ts";
import { runCampaign } from "../src/campaign/run.ts";
import { defaultCascade } from "../src/campaign/plan.ts";
import { estimateTokens, clipToTokens } from "../src/core/tokens.ts";
import { withProject, SAMPLE } from "./helpers.ts";

const BUDGETS = [1, 2, 3, 5, 8, 10, 15, 20, 30, 50, 75, 100, 200, 400, 800];
const QUERIES = ["", "login", "how does the token signing work", "the of and", "x", "🙂 ünï", "a".repeat(200)];

describe("budget is a hard promise, measured on the delivered text", () => {
  test("focus: delivered context ≤ budget, reported == actual, never negative remaining", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      for (const budget of BUDGETS) {
        for (const q of QUERIES) {
          const m = materialize(root, { query: q, maxTokens: budget, record: false })!;
          expect(estimateTokens(m.context)).toBeLessThanOrEqual(budget);
          expect(m.usedTokens).toBe(estimateTokens(m.context));
          expect(m.position.budget).toBeGreaterThanOrEqual(0);
          expect(m.receipt.kept.length).toBe(m.receipt.items.filter((i) => i.kept).length);
        }
      }
    }));

  test("cascade: delivered context ≤ budget at every budget, reported == actual", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      for (const budget of BUDGETS) {
        for (const q of QUERIES) {
          const r = runCampaign(root, defaultCascade(q || "x", budget))!;
          expect(estimateTokens(r.context)).toBeLessThanOrEqual(budget);
          expect(r.usedTokens).toBe(estimateTokens(r.context));
        }
      }
    }));

  test("a budget smaller than the header clips the header instead of overshooting", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const m = materialize(root, { query: "login", maxTokens: 1, record: false })!;
      expect(estimateTokens(m.context)).toBeLessThanOrEqual(1);
      expect(materialize(root, { query: "login", maxTokens: 0, record: false })!.context).toBe("");
    }));

  test("clipToTokens returns the longest prefix that fits", () => {
    const text = "function estimateTokens(text: string): number { return 1; }";
    for (const max of [0, 1, 3, 6, 100]) {
      const out = clipToTokens(text, max);
      expect(estimateTokens(out)).toBeLessThanOrEqual(max);
      expect(text.startsWith(out)).toBe(true);
      if (out.length < text.length) expect(estimateTokens(text.slice(0, out.length + 1))).toBeGreaterThan(max);
    }
  });
});
