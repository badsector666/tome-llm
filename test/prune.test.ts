import { describe, test, expect } from "bun:test";
import { spawnSync } from "child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "fs";
import { join } from "path";
import { note, proposals, sanitize, emptyUsage, NEVER_PRUNE } from "../src/guard/usage.ts";
import { applyDeny, restoreDeny } from "../src/guard/prune.ts";
import { runPosttool, runSession, loadUsage } from "../src/guard/hook.ts";
import { withProject } from "./helpers.ts";

const MAIN = join(import.meta.dir, "../src/cli/main.ts");
const cli = (root: string, ...a: string[]) => spawnSync("bun", [MAIN, ...a], { cwd: root, encoding: "utf8" });
const sessions = (n: number, tools: Record<string, number[]> = {}) => {
  const u = emptyUsage();
  for (let i = 0; i < n; i++) { note(u, `s${i}`); for (const [t, at] of Object.entries(tools)) if (at.includes(i)) note(u, `s${i}`, t); }
  return u;
};

describe("idle tool detection", () => {
  test("nothing is proposed before enough sessions have been seen", () => expect(proposals(sessions(5))).toEqual([]));
  test("optional built-ins unused for N sessions are proposed; used ones are not", () => {
    const p = proposals(sessions(8, { WebSearch: [7], Bash: [0, 1] })).map((x) => x.tool);
    expect(p).toContain("NotebookEdit");
    expect(p).toContain("WebFetch");
    expect(p).not.toContain("WebSearch");
  });
  test("an MCP tool seen before but idle for the window is proposed, with its history", () => {
    const p = proposals(sessions(10, { mcp__db__query: [0, 1, 2] }));
    expect(p.find((x) => x.tool === "mcp__db__query")?.reason).toMatch(/3 older sessions/);
  });
  test("core tools are never proposed, even when named in --catalog", () => {
    const p = proposals(sessions(10), ["Bash", "Edit", "Task", "mcp__x__y"]).map((x) => x.tool);
    for (const t of NEVER_PRUNE) expect(p).not.toContain(t);
    expect(p).toContain("mcp__x__y");
  });
  test("junk usage data degrades to empty, never throws", () => {
    for (const bad of [null, undefined, 5, "x", [], { sessions: 1 }, { sessions: [], tools: null }]) expect(sanitize(bad)).toEqual(emptyUsage());
    expect(sanitize({ sessions: ["a", 3], tools: { T: ["a", 9], U: "no" } })).toEqual({ sessions: ["a"], tools: { T: ["a"] } });
  });
});

describe("deny list apply and restore", () => {
  test("apply keeps the user's own rules; restore removes only what apply added", () => {
    const base = { model: "x", permissions: { deny: ["Bash(rm:*)", "WebFetch"], allow: ["Read"] } };
    const { settings, added } = applyDeny(base, ["WebFetch", "NotebookEdit"]);
    expect(added).toEqual(["NotebookEdit"]); // WebFetch was the user's own rule
    expect(restoreDeny(settings, added)).toEqual(base);
  });
  test("restore leaves no empty permissions behind, and tolerates files without any", () => {
    const { settings, added } = applyDeny({}, ["NotebookEdit"]);
    expect(restoreDeny(settings, added)).toEqual({});
    expect(restoreDeny({ a: 1 }, ["X"])).toEqual({ a: 1 });
    expect(applyDeny({ permissions: { deny: "oops" } } as any, ["X"]).added).toEqual(["X"]);
  });
});

describe("prune CLI is quiet and safe when there is nothing to work with", () => {
  test("no usage, too few sessions, and a corrupt usage file: a message, exit 0, no settings written", () =>
    withProject({ "a.txt": "x" }, async (root) => {
      let r = cli(root, "prune");
      expect([r.status, r.stdout]).toEqual([0, expect.stringContaining("no tool usage recorded")]);
      expect(cli(root, "prune", "apply").status).toBe(0);
      expect(existsSync(join(root, ".claude/settings.local.json"))).toBe(false);
      mkdirSync(join(root, ".tome/guard"), { recursive: true });
      writeFileSync(join(root, ".tome/guard/usage.json"), "{not json");
      r = cli(root, "prune");
      expect([r.status, r.stderr]).toEqual([0, ""]);
      expect(cli(root, "prune", "restore").stdout).toContain("nothing to restore");
    }));
  test("end to end: hooks record usage, report lists idle tools, apply denies, restore undoes", () =>
    withProject({ "a.txt": "x" }, async (root) => {
      const ev = (sid: string, tool: string) => JSON.stringify({ session_id: sid, cwd: root, tool_name: tool, tool_input: { command: "ls" }, tool_response: { stdout: "ok" } });
      for (let i = 0; i < 6; i++) runPosttool(ev(`s${i}`, "Bash"));
      runSession(JSON.stringify({ cwd: root, session_id: "s6" })); // a session with no tool call counts too
      expect(loadUsage(root).sessions.length).toBe(7);
      expect(cli(root, "prune").stdout).toContain("NotebookEdit");
      const file = join(root, ".claude/settings.local.json");
      expect(cli(root, "prune", "apply").stdout).toContain("denied");
      expect(JSON.parse(readFileSync(file, "utf8")).permissions.deny).toContain("WebSearch");
      expect(cli(root, "prune", "apply").stdout).toContain("already denied");
      expect(cli(root, "prune", "restore").stdout).toContain("restored");
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({});
    }));
});
