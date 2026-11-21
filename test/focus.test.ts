import { describe, test, expect } from "bun:test";
import { init } from "../src/snapshot/init.ts";
import { materialize, positionString } from "../src/core/focus.ts";
import { loadHistory } from "../src/core/history.ts";
import { formatReceipt } from "../src/core/receipt.ts";
import { sliceSymbol } from "../src/core/slice.ts";
import { materializeMulti } from "../src/core/workspace.ts";
import { withProject, SAMPLE } from "./helpers.ts";

describe("focus", () => {
  test("stays under budget and keeps the best match first", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const mat = materialize(root, { query: "login", maxTokens: 400, record: false })!;
      expect(mat.usedTokens).toBeLessThanOrEqual(400);
      expect(mat.receipt.kept[0]).toBe("src/auth/login.ts");
      expect(mat.context.startsWith("tome:")).toBe(true);
    }));

  test("a tight budget keeps the top match, not whatever is densest", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const mat = materialize(root, { query: "login", maxTokens: 45, record: false })!;
      expect(mat.usedTokens).toBeLessThanOrEqual(45);
      expect(mat.receipt.kept).toContain("src/auth/login.ts");
    }));

  test("an oversized top match is trimmed to fit instead of dropped", () => {
    const big = Array.from({ length: 12 }, (_, i) => `export function step${i}(input: number) { return input; }`).join("\n");
    return withProject({ "src/big.ts": big + "\n" }, async (root) => {
      await init({ root });
      const full = materialize(root, { query: "big", maxTokens: 800, record: false })!;
      const tight = materialize(root, { query: "big", maxTokens: 60, record: false })!;
      const item = (m: typeof full) => m.receipt.items.find((i) => i.path === "src/big.ts")!;
      expect(item(full).reason).toBe("packed");
      expect(item(tight).reason).toBe("trimmed");
      expect(item(tight).kept).toBe(true);
      expect(tight.usedTokens).toBeLessThanOrEqual(60);
      expect(tight.usedTokens).toBeLessThan(full.usedTokens);
    });
  });

  test("records history unless told not to", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      materialize(root, { query: "login", record: false });
      expect(loadHistory(root).length).toBe(0);
      materialize(root, { query: "login" });
      expect(loadHistory(root).length).toBe(1);
    }));

  test("receipt lists every decision with scores", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const { receipt } = materialize(root, { query: "login", record: false })!;
      expect(receipt.items.every((i) => typeof i.reason === "string")).toBe(true);
      expect(receipt.items.find((i) => i.path === "src/auth/login.ts")!.score).toBeGreaterThan(0);
      expect(formatReceipt(receipt).startsWith("receipt budget=")).toBe(true);
    }));

  test("a trimmed file keeps the lines that answer the query, not just the first ones", () => {
    const big = Array.from({ length: 40 }, (_, i) => `export function step${i}(input: number) { return input; }`).join("\n");
    return withProject({ "src/big.ts": big + "\n" }, async (root) => {
      await init({ root });
      const mat = materialize(root, { query: "step33", maxTokens: 60, record: false })!;
      expect(mat.usedTokens).toBeLessThanOrEqual(60);
      expect(mat.context.includes("function step33(")).toBe(true);
    });
  });

  test("exclude hides files already shown but keeps the rest of the ranking", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const first = materialize(root, { query: "login token", maxTokens: 400, record: false })!;
      const next = materialize(root, { query: "login token", maxTokens: 400, record: false, exclude: first.receipt.kept })!;
      for (const p of first.receipt.kept) expect(next.receipt.kept).not.toContain(p);
    }));

  test("returns null when there is no snapshot", () =>
    withProject(SAMPLE, async (root) => {
      expect(materialize(root, { query: "x" })).toBeNull();
      expect(positionString(root)).toBe("tome:not-ready");
    }));

  test("the position string carries the last focus", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      materialize(root, { query: "login" });
      const pos = positionString(root);
      expect(pos.startsWith("tome:")).toBe(true);
      expect(pos.includes("src/auth/login.ts")).toBe(true);
    }));
});

describe("workspace", () => {
  test("picks the root that matches and records history only there", () =>
    withProject(SAMPLE, (a) =>
      withProject({ "lib/zzz.ts": "export function zzz() {}\n" }, async (b) => {
        await init({ root: a });
        await init({ root: b });
        const mat = materializeMulti([a, b], { query: "login", maxTokens: 300 })!;
        expect(mat.receipt.kept).toContain("src/auth/login.ts");
        expect(loadHistory(a).length).toBe(1);
        expect(loadHistory(b).length).toBe(0);
      })));
});

describe("slice", () => {
  test("returns exactly one symbol's body", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const r = sliceSymbol(root, "src/auth/token.ts:signToken", 200);
      expect(r.ok).toBe(true);
      expect(r.text.includes("signToken")).toBe(true);
      expect(r.text.includes("verifyToken")).toBe(false);
      expect(r.used).toBeLessThanOrEqual(200);
    }));

  test("respects a tiny budget", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const r = sliceSymbol(root, "src/auth/login.ts:login", 15);
      expect(r.ok).toBe(true);
      expect(r.used).toBeLessThanOrEqual(15);
    }));

  test("unknown symbol, missing file and a directory all fail cleanly", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      expect(sliceSymbol(root, "src/auth/token.ts:nope").text).toBe("symbol-not-found: nope");
      expect(sliceSymbol(root, "src/ghost.ts").text).toBe("missing-file");
      expect(sliceSymbol(root, "src/auth").ok).toBe(false);
    }));

  test("never reads outside the project root", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      for (const ref of ["../outside.ts", "/etc/passwd:foo", "src/../../x.ts"]) {
        const r = sliceSymbol(root, ref);
        expect(r.ok).toBe(false);
        expect(r.text).toBe("outside-root");
      }
    }));

  test("methods resolve by qualified name and by bare name", () =>
    withProject({ "src/auth.ts": "export class Auth {\n  login(u: string) {\n    return u;\n  }\n  logout() {\n    return 1;\n  }\n}\n" }, async (root) => {
      await init({ root });
      const q = sliceSymbol(root, "src/auth.ts:Auth.login", 200);
      const bare = sliceSymbol(root, "src/auth.ts:login", 200);
      expect(q.ok).toBe(true);
      expect(q.text).toBe(bare.text);
      expect(q.text.includes("logout")).toBe(false);
    }));

  test("not-ready without a snapshot", () =>
    withProject(SAMPLE, async (root) => {
      expect(sliceSymbol(root, "src/auth/token.ts").text).toBe("not-ready");
    }));
});
