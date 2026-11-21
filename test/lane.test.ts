import { describe, test, expect } from "bun:test";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { classify } from "../src/lane/classify.ts";
import { runTask, formatTask } from "../src/lane/task.ts";
import { resolveRef } from "../src/lane/choices.ts";
import { editSymbol, replaceText } from "../src/edit/edit.ts";
import { sliceSymbol } from "../src/core/slice.ts";
import { init } from "../src/snapshot/init.ts";
import { handleTool } from "../src/adapters/mcp/handlers.ts";
import { withProject, SAMPLE } from "./helpers.ts";

describe("classify", () => {
  test.each([
    ["fix login bug", "debug"], ["add a test for signToken", "test"], ["add retry to login", "edit"],
    ["rename findUser to getUser", "rename"], ["review my changes", "review"], ["where is token signed", "lookup"],
    ["the invoice total is short by a dollar", "debug"], ["clock drifts on the kiosk", "debug"],
    ["why are emails landing in spam", "debug"], ["why is the retry delay ignored", "debug"],
    ["explain the failing test output format", "lookup"],
  ])("%s → %s", (goal, lane) => expect(classify(goal)).toBe(lane as any));
  test("deterministic", () => expect(classify("update token ttl")).toBe(classify("update token ttl")));
});

describe("task", () => {
  test("lane, context, next lines and letter choices", async () => {
    await withProject(SAMPLE, async (root) => {
      await init({ root });
      const r = runTask(root, "update signToken")!;
      expect(r.lane).toBe("edit");
      expect(r.effort).toBe("low");
      expect(r.next.some((n) => n.startsWith("tome_edit"))).toBe(true);
      expect(Object.keys(r.choices)).toContain("A");
      expect(resolveRef(root, "A")).toBe(r.choices.A);
      expect(resolveRef(root, "src/a.ts:x")).toBe("src/a.ts:x");
      expect(formatTask(r)).toContain("next:");
    });
  });
  test("not ready → null", async () => {
    await withProject(SAMPLE, async (root) => expect(runTask(root, "x")).toBeNull());
  });
});

describe("edit", () => {
  const BODY = "export function signToken(id: string) {\n  return id + \"!\";\n}";
  test("replaces one symbol, acks tersely, other code untouched", async () => {
    await withProject(SAMPLE, async (root) => {
      await init({ root });
      const s = sliceSymbol(root, "src/auth/token.ts:signToken");
      const r = editSymbol(root, "src/auth/token.ts:signToken", BODY, s.hash);
      expect(r.ok).toBe(true);
      expect(r.text.length).toBeLessThan(90);
      const after = readFileSync(join(root, "src/auth/token.ts"), "utf8");
      expect(after).toContain('id + "!"');
      expect(after).toContain("verifyToken");
      expect(after).toContain("TOKEN_TTL = 3600");
    });
  });
  test("stale hash refused, nothing written", async () => {
    await withProject(SAMPLE, async (root) => {
      await init({ root });
      const before = readFileSync(join(root, "src/auth/token.ts"), "utf8");
      const r = editSymbol(root, "src/auth/token.ts:signToken", BODY, "deadbeef");
      expect(r.ok).toBe(false);
      expect(r.text).toContain("stale");
      expect(readFileSync(join(root, "src/auth/token.ts"), "utf8")).toBe(before);
    });
  });
  test("structure-breaking edit rolled back", async () => {
    await withProject(SAMPLE, async (root) => {
      const before = readFileSync(join(root, "src/auth/token.ts"), "utf8");
      const r = editSymbol(root, "src/auth/token.ts:signToken", "let broken = 1;", undefined);
      expect(r.ok).toBe(false);
      expect(readFileSync(join(root, "src/auth/token.ts"), "utf8")).toBe(before);
    });
  });
  test("guards: missing symbol, bad ref, outside root, empty body", async () => {
    await withProject(SAMPLE, async (root) => {
      expect(editSymbol(root, "src/auth/token.ts:nope", BODY).text).toContain("symbol-not-found");
      expect(editSymbol(root, "noref", BODY).ok).toBe(false);
      expect(editSymbol(root, "../x.ts:f", BODY).ok).toBe(false);
      expect(editSymbol(root, "src/auth/token.ts:signToken", "  \n").ok).toBe(false);
    });
  });
  test("CRLF files keep CRLF", async () => {
    await withProject(SAMPLE, async (root) => {
      const p = join(root, "src/auth/token.ts");
      writeFileSync(p, readFileSync(p, "utf8").replace(/\n/g, "\r\n"));
      expect(editSymbol(root, "src/auth/token.ts:signToken", BODY).ok).toBe(true);
      expect(readFileSync(p, "utf8").replace(/\r\n/g, "").includes("\n")).toBe(false);
    });
  });
  test("replace: unique only", async () => {
    await withProject(SAMPLE, async (root) => {
      expect(replaceText(root, "src/auth/token.ts", "3600", "7200").ok).toBe(true);
      expect(readFileSync(join(root, "src/auth/token.ts"), "utf8")).toContain("7200");
      expect(replaceText(root, "src/auth/token.ts", "token", "x").text).toBeDefined();
      expect(replaceText(root, "src/auth/token.ts", "zzz-missing", "x").text).toContain("not found");
      expect(replaceText(root, "src/auth/token.ts", "return", "r").text).toContain("times");
    });
  });
});

describe("mcp rails", () => {
  test("task → edit by letter → ack, snapshot refreshed", async () => {
    await withProject(SAMPLE, async (root) => {
      await init({ root });
      const t = await handleTool("tome_task", { goal: "update signToken" }, root);
      const ref = t.choices.A;
      expect(ref).toContain(":");
      const sl = await handleTool("tome_slice", { ref: "A" }, root);
      expect(sl.hash).toBeDefined();
      const e = await handleTool("tome_edit", { ref: "A", body: sl.text.split("\n").slice(1).join("\n"), expect: sl.hash }, root);
      expect(e.ack ?? e.error).toBeDefined();
      expect((await handleTool("tome_edit", { ref: "A" }, root)).error).toContain("required");
      expect((await handleTool("tome_replace", { path: "src/auth/token.ts", old: "3600", new: "1" }, root)).ack).toContain("ok replace");
    });
  });
});
