/** Custom cascade definitions: JSON parsing, root-scoped loading and MCP optional parameters. */

import { describe, test, expect } from "bun:test";
import { writeFileSync } from "fs";
import { join } from "path";
import { parseCascadeDef, loadCascadeDef } from "../src/campaign/def.ts";
import { init } from "../src/snapshot/init.ts";
import { handleRpc } from "../src/adapters/mcp/server.ts";
import { TOOLS } from "../src/adapters/mcp/definitions.ts";
import { withProject, SAMPLE } from "./helpers.ts";

const call = (root: string, args: object) =>
  handleRpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "tome_cascade", arguments: args } }, root);
const payload = (res: any) => JSON.parse(res.result.content[0].text);

describe("cascade definitions", () => {
  test("parses a JSON string with per-phase budgets, queries and silent flags", () => {
    const def = parseCascadeDef(JSON.stringify({
      id: "review", purpose: "review auth", budget: 900, fullSkeleton: true,
      phases: [
        { id: "setup", goal: "orient", budget: 200, query: "auth", silent: true, expose: ["src/auth"] },
        { id: "bodies", goal: "exact code", budget: 700, bodies: true },
      ],
    }));
    expect(def.id).toBe("review");
    expect(def.totalBudget).toBe(900);
    expect(def.fullSkeleton).toBe(true);
    expect(def.phases.map((p) => p.id)).toEqual(["setup", "bodies"]);
    expect(def.phases[0].query).toBe("auth");
    expect(def.phases[0].silent).toBe(true);
    expect(def.phases[0].expose).toEqual(["src/auth"]);
    expect(def.phases[1].bodies).toBe(true);
  });

  test("accepts an object and fills in sensible defaults", () => {
    const def = parseCascadeDef({ phases: [{ id: "only" }, {}] }, 600);
    expect(def.id).toBe("custom");
    expect(def.totalBudget).toBe(600);
    expect(def.phases.map((p) => p.budget)).toEqual([300, 300]);
    expect(def.phases[1].id).toBe("phase2");
    expect(def.fullSkeleton).toBe(false);
  });

  test("rejects malformed definitions with readable errors", () => {
    for (const bad of ["{", [], null, {}, { phases: [] }, { phases: "no" }, { phases: [null] }]) {
      expect(() => parseCascadeDef(bad)).toThrow();
    }
  });

  test("loads a definition from a file inside the root, and refuses paths outside it", () =>
    withProject(SAMPLE, (root) => {
      writeFileSync(join(root, "cascade.json"), JSON.stringify({ phases: [{ id: "one", budget: 100 }] }));
      expect(loadCascadeDef(root, "cascade.json").phases[0].id).toBe("one");
      expect(() => loadCascadeDef(root, "../escape.json")).toThrow(/outside project root/);
      expect(() => loadCascadeDef(root, "missing.json")).toThrow(/not found/);
    }));

  test("MCP schema advertises the optional definition parameters without adding a tool", () => {
    const cascade = TOOLS.find((t) => t.name === "tome_cascade")!;
    expect(Object.keys(cascade.inputSchema.properties)).toEqual(
      expect.arrayContaining(["purpose", "maxTokens", "def", "definition", "fullSkeleton"])
    );
  });

  test("MCP runs a definition by path, inline, and with full-skeleton export", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      writeFileSync(join(root, "cascade.json"), JSON.stringify({
        id: "file-def", purpose: "login",
        phases: [{ id: "only", goal: "find login", budget: 300 }],
      }));
      const byPath = payload(await call(root, { def: "cascade.json" }));
      expect(byPath.phases.map((p: any) => p.id)).toEqual(["only"]);

      const inline = payload(await call(root, {
        definition: { id: "inline", phases: [{ id: "setup", goal: "login", budget: 100, silent: true }, { id: "open", goal: "token", budget: 200 }] },
        fullSkeleton: true,
      }));
      expect(inline.phases.map((p: any) => p.id)).toEqual(["setup", "open"]);
      expect(inline.phases[0].silent).toBe(true);
      expect(inline.fullSkeleton).toBe(true);
      expect(inline.context.includes("## full-skeleton")).toBe(true);

      const bad = payload(await call(root, { definition: { phases: [] } }));
      expect(typeof bad.error).toBe("string");
    }));
});
