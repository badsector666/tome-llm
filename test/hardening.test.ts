import { describe, test, expect } from "bun:test";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { join } from "path";
import { scanRefs, formatRefs } from "../src/ops/refs.ts";
import { renameSymbol } from "../src/ops/rename.ts";
import { runBatch } from "../src/ops/batch.ts";
import { runCheck } from "../src/ops/check.ts";
import { editSymbol, replaceText } from "../src/edit/edit.ts";
import { insertAfter, deleteSymbol } from "../src/edit/insert.ts";
import { withVerify } from "../src/edit/verify.ts";
import { runTask } from "../src/lane/task.ts";
import { saveChoices, resolveRef } from "../src/lane/choices.ts";

import { helpText, TOPICS } from "../src/cli/help.ts";
import { init } from "../src/snapshot/init.ts";

import { withProject, SAMPLE } from "./helpers.ts";

const read = (root: string, p: string) => readFileSync(join(root, p), "utf8");
const MASKED = {
  ...SAMPLE,
  "src/auth/notes.ts": 'import { signToken } from "./token.ts";\n// signToken is called here\nconst msg = "signToken failed";\nconst tpl = `${signToken("a")} done`;\nexport const t = signToken("b");\n',
  "svc/app.py": 'def compute(x):\n    return x\n\n# compute is great\nlabel = "compute"\nvalue = compute(1)\n',
};
const ready = (files: Record<string, string>, fn: (root: string) => Promise<void>) => withProject(files, async (root) => { await init({ root }); await fn(root); });

describe("L1/L13 masked refs and rename", () => {
  test("refs: code only by default, strings/comments counted as skipped, --all includes them; definitions first", () => ready(MASKED, async (root) => {
    const code = scanRefs(root, "signToken")!;
    const notes = code.find((f) => f.path === "src/auth/notes.ts")!;
    expect(notes.lines).toEqual([1, 5]); // import and the plain call
    expect(notes.skippedLines).toEqual([2, 3, 4]); // comment, string, template interpolation (reported, not renamed)
    expect(code[0].path).toBe("src/auth/token.ts"); // definition file first
    expect(formatRefs("signToken", code)).toContain("defined: src/auth/token.ts:2");
    const all = scanRefs(root, "signToken", true)!.find((f) => f.path === "src/auth/notes.ts")!;
    expect(all.count).toBeGreaterThan(notes.count);
  }));
  test("rename leaves strings and comments alone unless all; python too", () => ready(MASKED, async (root) => {
    const r = renameSymbol(root, "signToken", "issueToken", true);
    expect(r.ok).toBe(true);
    expect(r.text).toContain("left alone");
    const n = read(root, "src/auth/notes.ts");
    expect(n).toContain('"signToken failed"');
    expect(n).toContain("// signToken is called here");
    expect(n).toContain('export const t = issueToken("b")');
    const p = renameSymbol(root, "compute", "calc", true);
    expect(p.ok).toBe(true);
    const py = read(root, "svc/app.py");
    expect(py).toContain("def calc(x)");
    expect(py).toContain("value = calc(1)");
    expect(py).toContain('label = "compute"');
    expect(py).toContain("# compute is great");
  }));
  test("rename --all includes strings and comments", () => ready(MASKED, async (root) => {
    expect(renameSymbol(root, "signToken", "issueToken", true, true).ok).toBe(true);
    expect(read(root, "src/auth/notes.ts")).toContain('"issueToken failed"');
  }));
});

describe("L2 batch sees its own edits", () => {
  test("insert a symbol, then rename it in the same batch", () => ready(SAMPLE, async (root) => {
    const r = runBatch(root, [
      { op: "insert", ref: "src/util/format.ts:pad", body: "export function padTwo(n: number) {\n  return pad(n);\n}" },
      { op: "rename", from: "padTwo", to: "padBoth" },
    ]);
    expect(r.ok).toBe(true);
    expect(read(root, "src/util/format.ts")).toContain("padBoth");
    expect(read(root, "src/util/format.ts")).not.toContain("padTwo");
  }));
});

describe("L4 insert and delete", () => {
  test("insert adds a symbol and acks; no-symbol and unbalanced code are refused", () => ready(SAMPLE, async (root) => {
    const r = insertAfter(root, "src/util/format.ts:pad", "export function upper(s: string) {\n  return s.toUpperCase();\n}");
    expect(r.ok).toBe(true);
    expect(r.text).toContain("ok insert src/util/format.ts:upper");
    const before = read(root, "src/util/format.ts");
    expect(insertAfter(root, "src/util/format.ts:pad", "let x = 1;").ok).toBe(false);
    expect(insertAfter(root, "src/util/format.ts:pad", "export function broken(s: string) {\n  return s;\n").ok).toBe(false);
    expect(read(root, "src/util/format.ts")).toBe(before);
  }));
  test("delete refuses while used, force overrides, unused deletes cleanly", () => ready(SAMPLE, async (root) => {
    const used = deleteSymbol(root, "src/auth/token.ts:signToken");
    expect(used.ok).toBe(false);
    expect(used.text).toContain("still used at src/auth/login.ts");
    expect(deleteSymbol(root, "src/auth/token.ts:verifyToken").ok).toBe(true);
    expect(read(root, "src/auth/token.ts")).not.toContain("verifyToken");
    expect(read(root, "src/auth/token.ts")).toContain("signToken");
    expect(deleteSymbol(root, "src/auth/token.ts:signToken", true).ok).toBe(true);
  }));
});

describe("L5 structure and verify", () => {
  test("edit with unbalanced brackets is rolled back", () => ready(SAMPLE, async (root) => {
    const before = read(root, "src/auth/token.ts");
    const r = editSymbol(root, "src/auth/token.ts:signToken", "export function signToken(id: string) {\n  return (id + \":\";\n}");
    expect(r.ok).toBe(false);
    expect(r.text).toContain("balance");
    expect(read(root, "src/auth/token.ts")).toBe(before);
  }));
  test("braces inside strings do not count", () => ready(SAMPLE, async (root) => {
    expect(editSymbol(root, "src/auth/token.ts:signToken", 'export function signToken(id: string) {\n  return "{" + id;\n}').ok).toBe(true);
  }));
  const pkg = (script: string) => ({ ...SAMPLE, "package.json": JSON.stringify({ name: "p", scripts: { typecheck: script } }) });
  test("verify rolls back an edit that makes the check fail", () => withProject(pkg("node -e \"process.exit(require('fs').readFileSync('src/util/format.ts','utf8').includes('BREAK')?1:0)\""), async (root) => {
    await init({ root });
    const before = read(root, "src/util/format.ts");
    const bad = withVerify(root, "src/util/format.ts", () => editSymbol(root, "src/util/format.ts:pad", 'export function pad(n: number) {\n  return "BREAK";\n}'));
    expect(bad.ok).toBe(false);
    expect(bad.text).toContain("rolled back");
    expect(read(root, "src/util/format.ts")).toBe(before);
    const good = withVerify(root, "src/util/format.ts", () => editSymbol(root, "src/util/format.ts:pad", "export function pad(n: number) {\n  return String(n);\n}"));
    expect(good.text).toContain("verified:typecheck");
  }), 30000);
  test("verify keeps the edit when the check already failed before it", () => withProject(pkg("node -e \"process.exit(1)\""), async (root) => {
    const r = withVerify(root, "src/util/format.ts", () => editSymbol(root, "src/util/format.ts:pad", "export function pad(n: number) {\n  return String(n);\n}"));
    expect(r.ok).toBe(true);
    expect(r.text).toContain("already failed");
  }), 30000);
});

describe("L3 check ecosystems", () => {
  const hasMake = Bun.which("make") !== null;
  test.skipIf(!hasMake)("Makefile target is used", () => withProject({ ...SAMPLE, Makefile: "test:\n\t@echo ok\n" }, async (root) => {
    expect(runCheck(root, "test").text).toMatch(/^PASS test/);
  }));
  test("unknown project says what it looked for", () => withProject(SAMPLE, async (root) => {
    expect(runCheck(root, "lint").text).toContain("Cargo.toml");
  }));
});

describe("L7/L8 task symbols and sessions", () => {
  test("A is the best-scoring symbol, not the first", () => ready(SAMPLE, async (root) => {
    const r = runTask(root, "change how verifyToken splits the token")!;
    expect(r.choices.A).toBe("src/auth/token.ts:verifyToken");
  }));
  test("two sessions keep their own letters", () => withProject(SAMPLE, async (root) => {
    mkdirSync(join(root, ".tome"));
    process.env.TOME_SESSION = "one"; saveChoices(root, ["a.ts:x"]);
    process.env.TOME_SESSION = "two"; saveChoices(root, ["b.ts:y"]);
    expect(resolveRef(root, "A")).toBe("b.ts:y");
    process.env.TOME_SESSION = "one";
    expect(resolveRef(root, "A")).toBe("a.ts:x");
    delete process.env.TOME_SESSION;
  }));
});

describe("L14 help", () => {
  test("help lists topics and every topic resolves", () => {
    expect(helpText()).toContain("explore");
    for (const t of Object.keys(TOPICS)) expect(helpText(t).length).toBeGreaterThan(20);
    expect(helpText("edit")).toContain("tome insert");
  });
});

describe("template interpolations are guarded", () => {
  const T = 'export function msg(a: string[], n: number) {\n  return `${a.join(", ")} has ${n} items`;\n}\n';
  test("a bracket dropped inside ${ } is rejected, a sound edit is accepted", () => ready({ "src/t.ts": T }, async (root) => {
    const before = read(root, "src/t.ts");
    const bad = editSymbol(root, "src/t.ts:msg", T.replace("${a.join", "${a.join").replace('", ")}', '", "}'));
    expect(bad.ok).toBe(false);
    expect(editSymbol(root, "src/t.ts:msg", T.replace("${n}", "${n)}")).ok).toBe(false);
    expect(read(root, "src/t.ts")).toBe(before);
    expect(editSymbol(root, "src/t.ts:msg", T.replace("items", "things")).ok).toBe(true);
    expect(editSymbol(root, "src/t.ts:msg", T.replace("${n}", "${n + (1)}")).ok).toBe(true);
  }));
});

describe("replace guard", () => {
  test("unbalancing replace refused in code, allowed with force, free in prose", () => ready({ ...SAMPLE, "NOTES.md": "smile :) ok\n" }, async (root) => {
    expect(replaceText(root, "src/auth/token.ts", "3600", "(3600").text).toContain("balance");
    expect(replaceText(root, "src/auth/token.ts", "3600", "(3600", true).ok).toBe(true);
    expect(replaceText(root, "NOTES.md", "smile :)", "smile").ok).toBe(true);
  }));
  test("conflict markers and dropped quotes are refused", () => ready(SAMPLE, async (root) => {
    expect(replaceText(root, "src/auth/token.ts", "3600", "3600\n<<<<<<< HEAD").ok).toBe(false);
    expect(replaceText(root, "src/auth/token.ts", 'TOKEN_TTL', 'TOKEN_TTL"').ok).toBe(false);
  }));
});
