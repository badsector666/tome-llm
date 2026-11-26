import { describe, test, expect } from "bun:test";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { join } from "path";
import { spawnSync } from "child_process";
import { decide, runPretool } from "../src/hooks/pretool.ts";
import { mergeHooks, hookCommand } from "../src/hooks/install.ts";
import { PROFILES, apiParams, claudeCodeSettings } from "../src/profile/table.ts";
import { formatStats, byTool } from "../src/stats/report.ts";
import { logCall, readCalls } from "../src/stats/log.ts";
import { init } from "../src/snapshot/init.ts";
import { cli as runCli } from "./cli-harness.ts";
import { withProject, SAMPLE } from "./helpers.ts";

const MAIN = join(import.meta.dir, "../src/cli/main.ts");
const cli = (root: string, args: string[]) => runCli(root, args);
const cliStdin = (root: string, args: string[], input: string) => spawnSync("bun", [MAIN, ...args], { cwd: root, input, encoding: "utf8" });
const big = (n: number) => Array.from({ length: n }, (_, i) => `line ${i}`).join("\n");

describe("hook decisions", () => {
  test("blocks whole-file Write over big existing file, allows new/small", () => withProject({ ...SAMPLE, "big.ts": big(300) }, async (root) => {
    expect(decide({ tool_name: "Write", cwd: root, tool_input: { file_path: "big.ts" } }, {}).block).toBe(true);
    expect(decide({ tool_name: "Write", cwd: root, tool_input: { file_path: "new.ts" } }, {}).block).toBe(false);
    expect(decide({ tool_name: "Write", cwd: root, tool_input: { file_path: "src/util/format.ts" } }, {}).block).toBe(false);
    expect(decide({ tool_name: "Write", cwd: root, tool_input: { file_path: "big.ts" } }, { TOME_HOOKS: "off" }).block).toBe(false);
  }));
  test("blocks unranged Read of big file only", () => withProject({ ...SAMPLE, "huge.ts": big(1500) }, async (root) => {
    const d = decide({ tool_name: "Read", cwd: root, tool_input: { file_path: "huge.ts" } }, {});
    expect(d.block).toBe(true);
    expect(d.message).toContain("tome slice");
    expect(decide({ tool_name: "Read", cwd: root, tool_input: { file_path: "huge.ts", limit: 50 } }, {}).block).toBe(false);
    expect(decide({ tool_name: "Edit", cwd: root, tool_input: { file_path: "huge.ts" } }, {}).block).toBe(false);
  }));
  test("blocked calls are logged for tuning", () => withProject({ ...SAMPLE, "huge.ts": big(1500) }, async (root) => {
    mkdirSync(join(root, ".tome"));
    const r = cliStdin(root, ["hook", "pretool"], JSON.stringify({ tool_name: "Read", cwd: root, tool_input: { file_path: "huge.ts" } }));
    expect(r.status).toBe(2);
    expect(readCalls(root).some((c) => c.tool === "hook_block_Read")).toBe(true);
  }));
  test("fails open on junk; exit codes", () => {
    expect(runPretool("not json")).toBe(0);
    expect(runPretool("{}")).toBe(0);
  });
});

describe("hook install", () => {
  test("merge keeps foreign settings, is idempotent, uninstall is exact", () => {
    const base = { model: "x", hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo hi" }] }], Stop: [{ hooks: [] }] } };
    const on = mergeHooks(base, true);
    expect(on.hooks.PreToolUse.length).toBe(2);
    expect(mergeHooks(on, true).hooks.PreToolUse.length).toBe(2);
    expect(on.hooks.PreToolUse[1].hooks[0].command).toBe(hookCommand());
    expect(mergeHooks(on, false)).toEqual(base);
    expect(mergeHooks({}, false)).toEqual({});
  });
  test("--shared writes settings.json instead", () => withProject(SAMPLE, async (root) => {
    expect((await cli(root, ["hooks", "install", "--shared"])).status).toBe(0);
    expect(existsSync(join(root, ".claude/settings.json"))).toBe(true);
    expect(existsSync(join(root, ".claude/settings.local.json"))).toBe(false);
  }));
  test("CLI install/uninstall writes .claude/settings.local.json", () => withProject(SAMPLE, async (root) => {
    mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, ".claude/settings.local.json"), JSON.stringify({ model: "keep" }));
    expect((await cli(root, ["hooks", "install"])).status).toBe(0);
    const s = JSON.parse(readFileSync(join(root, ".claude/settings.local.json"), "utf8"));
    expect(s.model).toBe("keep");
    expect(s.hooks.PreToolUse[0].matcher).toBe("Write|Read");
    await cli(root, ["hooks", "uninstall"]);
    expect(JSON.parse(readFileSync(join(root, ".claude/settings.local.json"), "utf8"))).toEqual({ model: "keep" });
  }));
  test("hook command blocks with exit 2 and a message", () => withProject({ ...SAMPLE, "huge.ts": big(1500) }, async (root) => {
    const r = cliStdin(root, ["hook", "pretool"], JSON.stringify({ tool_name: "Read", cwd: root, tool_input: { file_path: "huge.ts" } }));
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("tome slice");
  }));
});

describe("profile", () => {
  test("tables are consistent and low disables thinking", () => {
    expect(claudeCodeSettings(PROFILES.low).env.MAX_THINKING_TOKENS).toBe("0");
    expect(claudeCodeSettings(PROFILES.low).effortLevel).toBe("low");
    expect(claudeCodeSettings(PROFILES.high).maxEffortLevel).toBe("high");
    expect((apiParams(PROFILES.low) as any).thinking).toBeUndefined();
    expect((apiParams(PROFILES.high) as any).thinking.budget_tokens).toBe(16000);
    for (const p of Object.values(PROFILES)) expect(Object.keys(p.tiers).sort()).toEqual(["debug", "edit", "lookup", "rename", "review", "test"]);
  });
  test("--write merges env only", () => withProject(SAMPLE, async (root) => {
    mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, ".claude/settings.local.json"), JSON.stringify({ model: "keep", env: { A: "1" } }));
    expect((await cli(root, ["profile", "mid", "--write"])).status).toBe(0);
    const s = JSON.parse(readFileSync(join(root, ".claude/settings.local.json"), "utf8"));
    expect(s).toEqual({ model: "keep", effortLevel: "medium", maxEffortLevel: "medium", env: { A: "1", MAX_THINKING_TOKENS: "4000", CLAUDE_CODE_MAX_OUTPUT_TOKENS: "8000" } });
    expect((await cli(root, ["profile", "bogus"])).status).toBe(1);
  }));
});

describe("stats", () => {
  test("logs, summarises, resets; never throws on bad root", () => withProject(SAMPLE, async (root) => {
    mkdirSync(join(root, ".tome"));
    logCall(root, "tome_task", { goal: "x" }, { lane: "edit", context: "abc" });
    logCall(root, "tome_edit", {}, "ok edit");
    expect(() => logCall("/nonexistent/zzz", "t", {}, {})).not.toThrow();
    const calls = readCalls(root);
    expect(byTool(calls).length).toBe(2);
    expect(formatStats(calls)).toContain("lane");
    expect((await cli(root, ["stats"])).stdout).toContain("tome_task");
    await cli(root, ["stats", "--reset"]);
    expect(existsSync(join(root, ".tome/stats.jsonl"))).toBe(false);
  }));
});

describe("CLI value flags (regression)", () => {
  test("replace --old/--new and edit --expect parse as values", () => withProject(SAMPLE, async (root) => {
    await init({ root });
    expect((await cli(root, ["replace", "src/auth/token.ts", "--old", "3600", "--new", "7200"])).status).toBe(0);
    expect(readFileSync(join(root, "src/auth/token.ts"), "utf8")).toContain("7200");
    const r = cliStdin(root, ["edit", "src/auth/token.ts:signToken", "--expect", "h:deadbeef"], "export function signToken(id: string) {\n  return id;\n}");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("stale");
  }));
});
