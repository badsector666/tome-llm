import { describe, test, expect } from "bun:test";
import { toCall } from "../src/guard/calls.ts";
import { detect } from "../src/guard/loop.ts";
import { learn, render, invocation } from "../src/guard/facts.ts";
import { runPosttool, runSession, loadFacts } from "../src/guard/hook.ts";
import { withProject } from "./helpers.ts";
import type { Call } from "../src/guard/calls.ts";

const bash = (cmd: string, ok: boolean, err = ""): Call => ({ tool: "Bash", sig: `Bash:${cmd}`, ok, err, cmd });
const edit = (file: string, n: number, ok = true): Call => ({ tool: "Edit", sig: `Edit:${file}#${n}`, ok, err: "", file });

/** Index (1-based) of the first call after which a nudge fires, or 0. */
function firstNudge(calls: Call[]): number {
  const fired = {};
  for (let i = 1; i <= calls.length; i++) if (detect(calls.slice(0, i), fired)) return i;
  return 0;
}

describe("loop rules", () => {
  test("the same failing command is nudged on its third failure, not before", () =>
    expect(firstNudge(Array.from({ length: 6 }, () => bash("pytest -x", false, "command not found")))).toBe(3));
  test("the same error across different commands is nudged", () =>
    expect(firstNudge(["a", "b", "c", "d", "e"].map((x) => bash(`run ${x}`, false, "ModuleNotFoundError: no module #")))).toBe(4));
  test("edit churn while checks fail", () => {
    const calls: Call[] = [];
    for (let i = 0; i < 6; i++) { calls.push(edit("src/a.ts", i)); calls.push(bash("bun test", false, "TypeError: x is not a function")); }
    expect(firstNudge(calls)).toBeGreaterThan(0);
  });
  test("an identical successful call repeated is nudged; reads are exempt", () => {
    expect(firstNudge(Array.from({ length: 6 }, () => bash("ls", true)))).toBe(5);
    expect(firstNudge(Array.from({ length: 12 }, () => ({ tool: "Read", sig: "Read:a", ok: true, err: "" })))).toBe(0);
  });
  test("a productive test-fix loop (new error each time, then pass) is never nudged", () => {
    const calls: Call[] = [];
    for (let i = 0; i < 4; i++) { calls.push(edit("src/a.ts", i)); calls.push(bash("bun test", false, `expected ${"abcd"[i]} to equal something-${i}-unique${"q".repeat(i * 3)}`)); }
    calls.push(edit("src/a.ts", 9)); calls.push(bash("bun test", true));
    expect(firstNudge(calls)).toBe(0);
  });
  test("nudges are rationed: a cooldown, and a rule needs more sightings to repeat", () => {
    const fired: Record<string, number> = {}, calls: Call[] = [], out: number[] = [];
    for (let i = 1; i <= 12; i++) {
      calls.push(bash("make", false, "boom")); fired._since = (fired._since ?? Infinity) + 1;
      const n = detect(calls, fired);
      if (n) { fired[n.key] = (fired[n.key] ?? 0) + 1; fired._since = 0; out.push(i); }
    }
    expect(out).toEqual([3, 7, 11]);
  });
  test("the same command failing with a changing error is progress, not a loop", () => {
    const calls = Array.from({ length: 6 }, (_, i) => bash("bun test", false, `expected ${"abcdef"[i]} to equal different-thing-${"z".repeat(i)}`));
    expect(firstNudge(calls)).toBe(0);
  });
});

describe("payload parsing", () => {
  test("failure events, is_error and exit codes all mean failed; plain output means ok", () => {
    expect(toCall({ tool_name: "Bash", hook_event_name: "PostToolUseFailure", tool_input: { command: "x" }, error: "Exit code 1\nboom" })!.ok).toBe(false);
    expect(toCall({ tool_name: "Bash", tool_input: { command: "x" }, tool_response: { stdout: "Exit code 2\nbad" } })!.ok).toBe(false);
    expect(toCall({ tool_name: "Bash", tool_input: { command: "x" }, tool_response: { stdout: "fine", stderr: "" } })!.ok).toBe(true);
    expect(toCall({})).toBeNull();
  });
  test("error signatures blur paths and numbers", () => {
    const a = toCall({ tool_name: "Bash", hook_event_name: "PostToolUseFailure", tool_input: { command: "x" }, error: "Error: cannot open /tmp/a1/b.txt line 12" })!;
    const b = toCall({ tool_name: "Bash", hook_event_name: "PostToolUseFailure", tool_input: { command: "y" }, error: "Error: cannot open /var/z/q.txt line 99" })!;
    expect(a.err).toBe(b.err);
  });
});

describe("facts", () => {
  test("invocation strips wrappers, env and cd", () => {
    expect(invocation("cd x && FOO=1 python -m pytest -x tests")).toEqual({ intent: "pytest", prefix: "python -m pytest" });
    expect(invocation("npx tsc --noEmit")).toEqual({ intent: "tsc", prefix: "npx tsc" });
  });
  test("a fact needs two sessions; one is a coincidence", () => {
    const facts = {};
    const s = [bash("pytest tests", false, "command not found"), bash("python -m pytest tests", true)];
    learn(s, facts, "s1");
    expect(render(facts)).toBe("");
    learn(s, facts, "s1"); // same session again: still one
    expect(render(facts)).toBe("");
    learn(s, facts, "s2");
    expect(render(facts)).toContain("use `python -m pytest`, not `pytest`");
  });
  test("a failure followed by an unrelated tool teaches nothing", () => {
    const facts = {};
    learn([bash("pytest", false, "x"), bash("ls", true)], facts, "s1");
    expect(Object.keys(facts)).toEqual([]);
  });
});

describe("hooks end to end", () => {
  test("posttool records, nudges with exit 2, and SessionStart states a confirmed fact", () =>
    withProject({ "a.txt": "x" }, async (root) => {
      const ev = (id: string, cmd: string, fail: boolean) => JSON.stringify({ session_id: id, cwd: root, tool_name: "Bash", hook_event_name: fail ? "PostToolUseFailure" : "PostToolUse", tool_input: { command: cmd }, ...(fail ? { error: "Exit code 127\nbash: pytest: command not found" } : { tool_response: { stdout: "ok" } }) });
      const quiet = console.error; const heard: string[] = []; console.error = (m: string) => heard.push(m);
      try {
        const codes = [1, 2, 3].map(() => runPosttool(ev("s1", "pytest t", true)));
        expect(codes).toEqual([0, 0, 2]);
        expect(heard[0]).toContain("failed repeatedly");
        runPosttool(ev("s1", "python -m pytest t", false));
        runPosttool(ev("s2", "pytest t", true));
        runPosttool(ev("s2", "python -m pytest t", false));
      } finally { console.error = quiet; }
      expect(Object.keys(loadFacts(root)).length).toBe(1);
      const log = console.log; const said: string[] = []; console.log = (m: string) => said.push(m);
      try { runSession(JSON.stringify({ cwd: root })); } finally { console.log = log; }
      expect(said.join("")).toContain("python -m pytest");
      expect(runPosttool(ev("s3", "ls", false), { TOME_GUARD: "off" })).toBe(0);
      expect(runPosttool("not json")).toBe(0);
    }));
});
