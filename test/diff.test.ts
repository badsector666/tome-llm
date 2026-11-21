import { describe, test, expect } from "bun:test";
import { writeFileSync, readFileSync, rmSync, renameSync } from "fs";
import { join } from "path";
import { spawnSync } from "child_process";
import { dirname } from "path";
import { fileURLToPath } from "url";
import { init } from "../src/snapshot/init.ts";
import { materializeDiff } from "../src/core/diff.ts";
import { parseUnifiedZero } from "../src/adapters/git-diff.ts";
import { touchedSymbols } from "../src/core/diff-symbols.ts";
import { estimateTokens } from "../src/core/tokens.ts";
import { gitRepo, git, withProject, SAMPLE } from "./helpers.ts";

const MAIN = join(dirname(fileURLToPath(import.meta.url)), "../src/cli/main.ts");
const edit = (root: string, rel: string, from: string, to: string) => writeFileSync(join(root, rel), readFileSync(join(root, rel), "utf8").replace(from, to));
const ok = (r: ReturnType<typeof materializeDiff>) => { if ("error" in r) throw new Error(r.error); return r; };
const repo = async (files = SAMPLE) => { const root = gitRepo(files); await init({ root }); return root; };
const done = (root: string) => rmSync(root, { recursive: true, force: true });

describe("diff parsing and symbol mapping", () => {
  test("hunks in new-file coordinates; renames, deletions, pure-deletion hunks and binaries", () => {
    const f = parseUnifiedZero("diff --git a.py b.py\n--- a.py\n+++ b.py\n@@ -3,2 +3,3 @@ def f\n@@ -10 +11,0 @@\ndiff --git old.ts new.ts\nsimilarity index 90%\nrename from old.ts\nrename to new.ts\ndiff --git gone.ts gone.ts\ndeleted file mode 100644\n--- gone.ts\n+++ /dev/null\n@@ -1,2 +0,0 @@\ndiff --git img.png img.png\nBinary files img.png and img.png differ\n");
    expect(f.map((x) => `${x.status}:${x.path}`)).toEqual(["M:b.py", "R:new.ts", "D:gone.ts", "M:img.png"]);
    expect(f[0].hunks).toEqual([[3, 5], [11, 12]]);
    expect(f[1].oldPath).toBe("old.ts");
    expect(f[3].binary).toBe(true);
  });

  test("the innermost symbol owns a changed line; lines between members belong to the class; outside any symbol is top level", () => {
    const S = (name: string, start: number, end: number, kind = "fn") => ({ path: "x", name, kind: kind as "fn", sig: name, start, end });
    const syms = [S("A", 1, 20, "class"), S("A.m1", 3, 8, "method"), S("A.m2", 10, 18, "method"), S("top", 22, 30)];
    const names = (h: [number, number][]) => touchedSymbols(syms, h, 40).touched.map((t) => `${t.name}×${t.changed}`);
    expect(names([[5, 5]])).toEqual(["A.m1×1"]);
    expect(names([[5, 5], [12, 13]])).toEqual(["A.m1×1", "A.m2×2"]);
    expect(names([[19, 19]])).toEqual(["A×1"]);
    expect(names([[8, 10]])).toEqual(["A×1", "A.m1×1", "A.m2×1"]);
    const top = touchedSymbols(syms, [[21, 21]], 40);
    expect(top.touched).toEqual([]);
    expect(top.topLevel).toBe(1);
  });
});

describe("tome diff on real git repos", () => {
  test("a changed function body touches only that function, with the right line count and body", async () => {
    const root = await repo();
    try {
      edit(root, "src/auth/token.ts", "return id + \":\" + TOKEN_TTL;", "return id + \":\" + TOKEN_TTL + \"!\";");
      const r = ok(materializeDiff(root));
      expect(r.files.map((f) => f.path)).toEqual(["src/auth/token.ts"]);
      expect(r.files[0].touched.map((t) => `${t.name}×${t.changed}`)).toEqual(["signToken×1"]);
      expect(r.context).toContain("## changed");
      expect(r.context).toContain("### src/auth/token.ts:signToken");
      expect(r.context).not.toContain("verifyToken");
    } finally { done(root); }
  });

  test("staged, unstaged and untracked work are all included; untracked files list every symbol", async () => {
    const root = await repo();
    try {
      edit(root, "src/util/format.ts", "padStart(2", "padStart(3");
      git(root, "add", "src/util/format.ts");
      edit(root, "src/db/users.ts", "u.name === name", "u.name === name && true");
      writeFileSync(join(root, "src/fresh.ts"), "export function brandNew() {\n  return 1;\n}\nexport const FLAG = 2;\n");
      const r = ok(materializeDiff(root));
      expect(r.files.map((f) => f.path).sort()).toEqual(["src/db/users.ts", "src/fresh.ts", "src/util/format.ts"]);
      const fresh = r.files.find((f) => f.path === "src/fresh.ts")!;
      expect(fresh.status).toBe("A");
      expect(fresh.touched.map((t) => t.name)).toEqual(["brandNew", "FLAG"]);
    } finally { done(root); }
  });

  test("a pure deletion inside a function still touches it; import-line edits are top level", async () => {
    const root = await repo();
    try {
      edit(root, "src/auth/login.ts", "  if (!user) return null;\n", "");
      edit(root, "src/auth/login.ts", 'import { signToken } from "./token.ts";', 'import { signToken, verifyToken } from "./token.ts";');
      const f = ok(materializeDiff(root)).files[0];
      expect(f.touched.map((t) => t.name)).toEqual(["login"]);
      expect(f.topLevel).toBe(1);
    } finally { done(root); }
  });

  test("impact: importers that USE the changed name rank first; tests are found by import and by name", async () => {
    const root = await repo({ ...SAMPLE, "src/auth/token.test.ts": 'import { signToken } from "./token.ts";\nexport function t() {\n  return signToken("a");\n}\n', "src/other.ts": 'import { TOKEN_TTL } from "./auth/token.ts";\nexport const x = TOKEN_TTL;\n' });
    try {
      edit(root, "src/auth/token.ts", "return id + \":\" + TOKEN_TTL;", "return id + \"-\" + TOKEN_TTL;");
      const r = ok(materializeDiff(root));
      const byPath = Object.fromEntries(r.impact.map((i) => [i.path, i.uses]));
      expect(byPath["src/auth/login.ts"]).toContain("signToken");
      expect(byPath["src/other.ts"]).toEqual([]); // imports the file but not the changed symbol
      expect(r.impact[0].uses.length).toBeGreaterThan(0);
      expect(r.tests).toContain("src/auth/token.test.ts");
      expect(r.context).toContain("## impact");
      expect(r.context).toContain("## tests");
    } finally { done(root); }
  });

  test("deleted and renamed files: removed symbols are listed and their importers flagged", async () => {
    const root = await repo();
    try {
      git(root, "rm", "-q", "src/auth/token.ts");
      renameSync(join(root, "src/util/format.ts"), join(root, "src/util/fmt.ts"));
      git(root, "add", "-A");
      const r = ok(materializeDiff(root));
      const del = r.files.find((f) => f.status === "D")!;
      expect(del.removedNames).toEqual(["TOKEN_TTL", "signToken", "verifyToken"]);
      const ren = r.files.find((f) => f.status === "R")!;
      expect(ren.oldPath).toBe("src/util/format.ts");
      expect(r.impact.map((i) => i.path)).toContain("src/auth/login.ts"); // imported the deleted file
    } finally { done(root); }
  });

  test("a base ref diffs against the merge-base: branch work only, not what the base moved on to", async () => {
    const root = await repo();
    try {
      const main = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: root, encoding: "utf8" }).stdout.trim();
      git(root, "checkout", "-q", "-b", "feature");
      edit(root, "src/db/users.ts", "u.name === name", "u.name === name || false");
      git(root, "commit", "-qam", "feature work");
      git(root, "checkout", "-q", main);
      edit(root, "src/util/format.ts", "padStart(2", "padStart(4");
      git(root, "commit", "-qam", "main moved on");
      git(root, "checkout", "-q", "feature");
      expect(ok(materializeDiff(root, { base: main })).files.map((f) => f.path)).toEqual(["src/db/users.ts"]);
      expect(ok(materializeDiff(root)).files).toEqual([]); // vs HEAD, the branch is clean
    } finally { done(root); }
  });

  test("Tome's own .tome/ directory is never reported as a change, even without a .gitignore entry", async () => {
    const root = await repo();
    try { expect(ok(materializeDiff(root)).files).toEqual([]); } finally { done(root); }
  });

  test("errors: not a git repo, unknown ref; an empty repo (no commits) works", () =>
    withProject(SAMPLE, async (root) => {
      expect(materializeDiff(root)).toEqual({ error: "not a git work tree" });
      git(root, "init", "-q");
      const r = ok(materializeDiff(root));
      expect(r.files.length).toBeGreaterThan(0); // everything is new
      expect(r.files.every((f) => f.status === "A")).toBe(true);
      git(root, "add", ".");
      git(root, "commit", "-qm", "x");
      expect("error" in materializeDiff(root, { base: "no-such-ref" })).toBe(true);
      expect(ok(materializeDiff(root)).files).toEqual([]);
      expect(ok(materializeDiff(root)).context).toContain("no changes");
    }));

  test("paths with spaces, CRLF files and Python methods", async () => {
    const root = await repo({ ...SAMPLE, "src/with space.ts": "export function sp() {\r\n  return 1;\r\n}\r\n", "svc/order.py": "class Order:\n    def cancel(self):\n        return True\n\n    def refund(self):\n        return 0\n" });
    try {
      edit(root, "src/with space.ts", "return 1;", "return 2;");
      edit(root, "svc/order.py", "return 0", "return 1");
      const r = ok(materializeDiff(root));
      expect(r.files.find((f) => f.path === "src/with space.ts")!.touched.map((t) => t.name)).toEqual(["sp"]);
      expect(r.files.find((f) => f.path === "svc/order.py")!.touched.map((t) => t.name)).toEqual(["Order.refund"]);
    } finally { done(root); }
  });

  test.skipIf(process.env.TOME_FAST === "1")("budget is a hard promise at every size, reported == actual; a 300-file diff stays fast", async () => {
    const many: Record<string, string> = { ...SAMPLE };
    for (let i = 0; i < 300; i++) many[`gen/f${i}.ts`] = `export function g${i}() {\n  return ${i};\n}\n`;
    const root = await repo(many);
    try {
      for (let i = 0; i < 300; i++) edit(root, `gen/f${i}.ts`, `return ${i};`, `return ${i + 1};`);
      for (const budget of [1, 8, 30, 60, 120, 300, 800, 1200, 5000]) {
        const t = performance.now();
        const r = ok(materializeDiff(root, { maxTokens: budget }));
        expect(estimateTokens(r.context)).toBeLessThanOrEqual(budget);
        expect(r.usedTokens).toBe(estimateTokens(r.context));
        expect(performance.now() - t).toBeLessThan(10000); // git on Windows is much slower than on Linux
      }
      expect(ok(materializeDiff(root, { maxTokens: 400 })).context).toContain("…+"); // says what was left out
    } finally { done(root); }
  }, 120000);

  test("CLI: `tome diff` prints context, --json is parseable, outside git it fails cleanly", async () => {
    const root = await repo();
    try {
      edit(root, "src/auth/token.ts", "TOKEN_TTL = 3600", "TOKEN_TTL = 7200");
      const run = (...a: string[]) => spawnSync(process.execPath, [MAIN, "diff", ...a], { cwd: root, encoding: "utf8" });
      expect(run().stdout).toContain("src/auth/token.ts");
      expect(JSON.parse(run("--json").stdout).files[0].touched[0].name).toBe("TOKEN_TTL");
    } finally { done(root); }
    await withProject(SAMPLE, async (plain) => {
      const x = spawnSync(process.execPath, [MAIN, "diff"], { cwd: plain, encoding: "utf8" });
      expect(x.status).toBe(1);
      expect(x.stderr).toContain("not a git work tree");
    });
  }, 60000);
});

