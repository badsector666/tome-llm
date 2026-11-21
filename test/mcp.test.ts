import { describe, test, expect } from "bun:test";
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { handleRpc } from "../src/adapters/mcp/server.ts";
import { TOOLS } from "../src/adapters/mcp/definitions.ts";
import { init } from "../src/snapshot/init.ts";
import { VERSION } from "../src/version.ts";
import { withProject, SAMPLE } from "./helpers.ts";

const PKG = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../package.json"), "utf8"));
const call = (root: string, name: string, args: object = {}) =>
  handleRpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, root);
const payload = (res: any) => JSON.parse(res.result.content[0].text);

describe("package", () => {
  test("version constant matches package.json", () => {
    expect(VERSION).toBe(PKG.version);
  });
  test("every exported entry point exists", () => {
    for (const target of Object.values(PKG.exports) as string[]) {
      expect(() => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", target))).not.toThrow();
    }
    expect(() => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", PKG.bin.tome))).not.toThrow();
  });
});

describe("mcp", () => {
  test("initialize reports the real version", async () => {
    const res = await handleRpc({ jsonrpc: "2.0", id: 1, method: "initialize" }, ".");
    expect(res!.result.serverInfo).toEqual({ name: "tome", version: VERSION });
  });

  test("lists all 18 tools, each with a schema", async () => {
    const res = await handleRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, ".");
    const names = res!.result.tools.map((t: any) => t.name);
    expect(names.length).toBe(18);
    expect(names).toContain("tome_diff");
    expect(names).toContain("tome_slice");
    expect(names).toContain("tome_cascade");
    expect(TOOLS.every((t) => t.inputSchema.type === "object")).toBe(true);
  });

  test("ping, notifications and unknown methods", async () => {
    expect((await handleRpc({ jsonrpc: "2.0", id: 3, method: "ping" }, "."))!.result).toEqual({});
    expect(await handleRpc({ jsonrpc: "2.0", method: "notifications/initialized" }, ".")).toBeNull();
    expect((await handleRpc({ jsonrpc: "2.0", id: 4, method: "nope" }, "."))!.error!.code).toBe(-32601);
  });

  test("detect → init → focus → slice → cascade over the protocol", () =>
    withProject(SAMPLE, async (root) => {
      expect(payload(await call(root, "tome_detect")).ready).toBe(false);
      expect(payload(await call(root, "tome_focus", { query: "login" })).error).toBe("not ready");

      expect(payload(await call(root, "tome_init")).ok).toBe(true);
      expect(payload(await call(root, "tome_detect")).ready).toBe(true);

      const focus = payload(await call(root, "tome_focus", { query: "login", maxTokens: 300 }));
      expect(focus.usedTokens).toBeLessThanOrEqual(300);

      const slice = payload(await call(root, "tome_slice", { ref: "src/auth/token.ts:signToken" }));
      expect(slice.text.includes("signToken")).toBe(true);

      const cascade = payload(await call(root, "tome_cascade", { purpose: "login", maxTokens: 400 }));
      expect(cascade.phases.map((p: any) => p.id)).toEqual(["survey", "select", "isolate"]);
      expect(payload(await call(root, "tome_position")).position.startsWith("tome:")).toBe(true);
    }));

  test("tool errors are flagged with isError", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const bad = await call(root, "tome_slice", { ref: "../escape.ts" });
      expect(bad!.result.isError).toBe(true);
      expect(payload(bad).error).toBe("outside-root");
      expect((await call(root, "tome_slice"))!.result.isError).toBe(true);
      expect((await call(root, "no_such_tool"))!.result.isError).toBe(true);
    }));
});
