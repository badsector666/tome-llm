/** Ranking gaps found by running Tome on an unfamiliar Python repo (microsoft/TokenEconomizer). */

import { describe, test, expect } from "bun:test";
import { init } from "../src/snapshot/init.ts";
import { rankPaths } from "../src/core/rank.ts";
import { roleFactor } from "../src/core/role.ts";
import { fileSummary } from "../src/extract/docs.ts";
import { gitLogPaths } from "../src/adapters/git.ts";
import { execFileSync } from "child_process";
import { withProject } from "./helpers.ts";

const py = (doc: string, fn: string) => `"""${doc}"""\n\ndef ${fn}(x):\n    return x\n`;

describe("rank: test and side-directory files do not outrank the code", () => {
  const files = {
    "pkg/loopguard/rules.py": py("Decide when to stop.", "assess_abort"),
    "tests/test_loopguard_rules.py": Array.from({ length: 30 }, (_, i) => `def test_loop_guard_rule_${i}(): pass`).join("\n") + "\n",
    "experiments/guard_loop.py": py("Experiment.", "guard_loop_runner"),
  };
  test("a query about the code lands on the code, not its tests", () =>
    withProject(files, async (root) => {
      const snap = await init({ root });
      expect(rankPaths(snap, "loop guard rules")[0]).toBe("pkg/loopguard/rules.py");
    }));
  test("asking for tests switches the demotion off", () => {
    expect(roleFactor("tests/test_a.py", ["login", "test"])).toBe(1);
    expect(roleFactor("tests/test_a.py", ["login"])).toBeLessThan(1);
    expect(roleFactor("experiments/a.py", ["experiment"])).toBe(1);
    expect(roleFactor("pkg/a.py", ["login"])).toBe(1);
  });
});

describe("rank: squashed identifiers", () => {
  const files = {
    "pkg/denylist.py": "def build(): pass\n",
    "pkg/winspawn.py": "def go(): pass\n",
    "pkg/list_all.py": "def all_items(): pass\n",
    "pkg/deny_other.py": "def other(): pass\n",
  };
  test("'deny list' finds denylist.py; 'windows process spawn' finds winspawn.py", () =>
    withProject(files, async (root) => {
      const snap = await init({ root });
      expect(rankPaths(snap, "deny list")[0]).toBe("pkg/denylist.py");
      expect(rankPaths(snap, "windows process spawn")[0]).toBe("pkg/winspawn.py");
    }));
});

describe("rank: doc summaries", () => {
  test("fileSummary reads Python docstrings, header comments and doc comments above declarations", () => {
    expect(fileSummary("a.py", py("Learn facts from sessions.", "distill"), [{ path: "a.py", name: "distill", kind: "fn", sig: "", start: 3, end: 4 }])).toContain("Learn facts");
    expect(fileSummary("a.ts", "// Pricing tables per model.\nexport const x = 1;\n", [])).toContain("Pricing tables");
    expect(fileSummary("a.ts", "/** Folds the stream. */\nexport function fold() {}\n", [{ path: "a.ts", name: "fold", kind: "fn", sig: "", start: 2, end: 2 }])).toContain("Folds the stream");
  });
  test("a query word that only a docstring uses still finds the file", () =>
    withProject({ "pkg/a.py": py("Distils repository facts from finished sessions.", "run"), "pkg/b.py": py("Unrelated.", "run") }, async (root) => {
      const snap = await init({ root });
      expect(rankPaths(snap, "finished sessions facts")[0]).toBe("pkg/a.py");
    }));
});

describe("git recency", () => {
  test("a bulk commit (import, shallow-clone root) marks nothing recent", () =>
    withProject({ "a.ts": "export const a = 1;\n" }, async (root) => {
      const git = (...a: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd: root, stdio: "ignore" });
      const { writeFileSync } = await import("fs");
      git("init", "-q");
      for (let i = 0; i < 40; i++) writeFileSync(`${root}/f${i}.ts`, `export const v${i} = ${i};\n`);
      git("add", "-A"); git("commit", "-qm", "import");
      expect(gitLogPaths(root, 5)).toEqual([]);
      writeFileSync(`${root}/f1.ts`, "export const v1 = 99;\n");
      git("commit", "-qam", "small change");
      expect(gitLogPaths(root, 5)).toEqual(["f1.ts"]);
    }));
});
