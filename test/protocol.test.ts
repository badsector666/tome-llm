import { describe, test, expect } from "bun:test";
import { spawnSync } from "child_process";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { handleRpc } from "../src/adapters/mcp/server.ts";
import { normalizeBudget, estimateTokens } from "../src/core/tokens.ts";
import { materialize } from "../src/core/focus.ts";
import { defaultCascade } from "../src/campaign/plan.ts";
import { init } from "../src/snapshot/init.ts";
import { withProject, SAMPLE } from "./helpers.ts";

const MAIN = join(dirname(fileURLToPath(import.meta.url)), "../src/cli/main.ts");
const rpc = (req: unknown, root = ".") => handleRpc(req as never, root);

describe("JSON-RPC requests that are not well-formed never throw", () => {
  test("non-object requests, non-string methods and invalid ids → Invalid Request", async () => {
    for (const bad of [null, 5, "x", [], [1], { method: 5 }, { method: {}, id: 1 }, { method: "ping", id: {} }, { method: "ping", id: [1] }]) {
      const res = await rpc(bad);
      expect(res?.error?.code).toBe(-32600);
    }
    expect(await rpc({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
  });

  test("tool arguments of the wrong type are ignored or rejected, never thrown", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      for (const args of [null, 5, "x", [], [1], { query: 5 }, { query: [] }, { paths: "x" }, { paths: [1, null] }, { maxTokens: "9" }, { maxTokens: -1 }, { maxTokens: NaN }, { purpose: 7 }, { ref: {} }]) {
        for (const name of ["tome_focus", "tome_hunt", "tome_slice", "tome_position", "tome_detect"]) {
          const res = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, root);
          expect(typeof res?.result?.content?.[0]?.text).toBe("string");
        }
      }
    }));
});

describe("budgets are sanitized once", () => {
  test("normalizeBudget", () => {
    expect(normalizeBudget(NaN, 800)).toBe(800);
    expect(normalizeBudget(Infinity, 800)).toBe(800);
    expect(normalizeBudget("9", 800)).toBe(800);
    expect(normalizeBudget(null, 800)).toBe(800);
    expect(normalizeBudget(-5, 800)).toBe(0);
    expect(normalizeBudget(3.7, 800)).toBe(3);
    expect(normalizeBudget(1e18, 800)).toBe(1_000_000);
  });

  test("focus and cascade stay finite and within the sanitized budget for any input", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      for (const b of [NaN, Infinity, -Infinity, -5, 0, 0.5, 3.7, 1e18, "800", null, {}] as never[]) {
        const m = materialize(root, { query: "login", maxTokens: b, record: false })!;
        expect(Number.isFinite(m.usedTokens) && Number.isFinite(m.position.budget) && m.position.budget >= 0).toBe(true);
        expect(Number.isFinite(defaultCascade("login", b).totalBudget!)).toBe(true);
      }
      expect(estimateTokens(materialize(root, { query: "login", maxTokens: -5, record: false })!.context)).toBe(0);
    }));
});

describe("MCP over stdio", () => {
  const talk = (input: string, root: string) => spawnSync(process.execPath, [MAIN, "mcp"], { cwd: root, input, encoding: "utf8", timeout: 15000 });

  test("a final message without a trailing newline is answered; an invalid line does not stop the server", () =>
    withProject(SAMPLE, async (root) => {
      const ping = (id: number) => JSON.stringify({ jsonrpc: "2.0", id, method: "ping" });
      const out = talk("{not json\n" + ping(1) + "\n" + ping(2), root).stdout; // no newline after the last message
      expect(out).toContain("-32700");
      expect(out).toContain('"id":1');
      expect(out).toContain('"id":2');
    }));

  test("a hostile request does not kill the server: later requests are still served", () =>
    withProject(SAMPLE, async (root) => {
      const lines = [JSON.stringify({ jsonrpc: "2.0", id: 1, method: 5 }), "null", "[]", JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" })];
      const r = talk(lines.join("\n") + "\n", root);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('"id":2');
    }));
});
