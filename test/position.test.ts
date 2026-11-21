import { describe, test, expect } from "bun:test";
import { serializePosition, parsePosition, createPosition, DEFAULT_BUDGET } from "../src/core/position.ts";
import { estimateTokens } from "../src/core/tokens.ts";
import { exportGoals } from "../src/core/history.ts";
import { pushHistory } from "../src/core/history.ts";
import { withProject } from "./helpers.ts";
import { mkdirSync } from "fs";
import { join } from "path";
import type { Snapshot } from "../src/core/types.ts";

describe("real-goal holdout export", () => {
  test("distinct logged goals, newest first, ignoring blanks", () =>
    withProject({}, async (root) => {
      mkdirSync(join(root, ".tome"), { recursive: true });
      const base = { snapshotHash: "x", focus: [] };
      pushHistory(root, { ...base, ts: 1, query: "fix login bug" });
      pushHistory(root, { ...base, ts: 2, query: "why is auth slow" });
      pushHistory(root, { ...base, ts: 3, query: "fix login bug" });
      pushHistory(root, { ...base, ts: 4, query: "  " });
      expect(exportGoals(root)).toEqual(["fix login bug", "why is auth slow"]);
    }));
});

describe("position", () => {
  test("roundtrip", () => {
    const pos = { snapshotHash: "abcdef12", focus: ["a.ts"], delta: ["b.ts"], budget: 400, ts: 1 };
    const back = parsePosition(serializePosition(pos))!;
    expect(back.focus).toEqual(["a.ts"]);
    expect(back.delta).toEqual(["b.ts"]);
    expect(back.budget).toBe(400);
  });

  test("rejects foreign strings", () => {
    expect(parsePosition("nope")).toBeNull();
  });

  test("createPosition caps focus at 12 and defaults the budget", () => {
    const snap = { hash: "h".repeat(16) } as Snapshot;
    const pos = createPosition(snap, Array.from({ length: 30 }, (_, i) => `f${i}.ts`));
    expect(pos.focus.length).toBe(12);
    expect(pos.budget).toBe(DEFAULT_BUDGET);
  });

  test("token estimate is ~4 chars per token", () => {
    expect(estimateTokens("abcdefgh")).toBeGreaterThanOrEqual(2);
    expect(estimateTokens("abcdefgh")).toBeLessThanOrEqual(4);
    expect(estimateTokens("")).toBe(0);
  });
});
