import { describe, test, expect } from "bun:test";
import { readFileSync } from "fs";
import { join } from "path";
import { scanRefs, formatRefs } from "../src/ops/refs.ts";
import { renameSymbol } from "../src/ops/rename.ts";
import { runCheck } from "../src/ops/check.ts";
import { runBatch } from "../src/ops/batch.ts";
import { init } from "../src/snapshot/init.ts";
import { handleTool } from "../src/adapters/mcp/handlers.ts";
import { withProject, SAMPLE } from "./helpers.ts";

const read = (root: string, p: string) => readFileSync(join(root, p), "utf8");
const ready = (fn: (root: string) => Promise<void>, files = SAMPLE) => withProject(files, async (root) => { await init({ root }); await fn(root); });

describe("refs", () => {
  test("whole-word uses with lines, capped format", () => ready(async (root) => {
    const f = scanRefs(root, "signToken")!;
    expect(f.map((x) => x.path).sort()).toEqual(["src/auth/login.ts", "src/auth/token.ts"]);
    expect(formatRefs("signToken", f)).toContain("signToken: 3 uses in 2 files");
    expect(scanRefs(root, "sign")!.length).toBe(0); // no partial-word hits
    expect(scanRefs(root, "not an ident")).toBeNull();
  }));
});

describe("rename", () => {
  test("dry run writes nothing; apply rewrites every use", () => ready(async (root) => {
    const before = read(root, "src/auth/login.ts");
    const d = renameSymbol(root, "signToken", "issueToken");
    expect(d.ok && d.text).toContain("dry-run");
    expect(read(root, "src/auth/login.ts")).toBe(before);
    const r = renameSymbol(root, "signToken", "issueToken", true);
    expect(r.text).toBe("ok rename signToken→issueToken 3 uses in 2 files");
    expect(read(root, "src/auth/login.ts")).toContain("issueToken(user.id)");
    expect(read(root, "src/auth/token.ts")).toContain("export function issueToken");
    expect(read(root, "src/auth/token.ts")).toContain("verifyToken");
  }));
  test("guards: collision, unknown symbol, bad identifier, same name", () => ready(async (root) => {
    expect(renameSymbol(root, "signToken", "verifyToken", true).text).toContain("collision");
    expect(renameSymbol(root, "nopeNope", "x", true).ok).toBe(false);
    expect(renameSymbol(root, "signToken", "bad name", true).ok).toBe(false);
    expect(renameSymbol(root, "signToken", "signToken", true).ok).toBe(false);
    expect(read(root, "src/auth/token.ts")).toContain("signToken");
  }));
  test("a Java block-local shadow does not protect the whole method", () => withProject({
    "src/K.java": "class K {\n  static int total() { return 1; }\n  void a() {\n    if (flag) { int total = 2; use(total); }\n    return total();\n  }\n}\n",
  }, async (root) => {
    await init({ root });
    expect(scanRefs(root, "total")![0].shadowed).toBeGreaterThan(0);
    expect(renameSymbol(root, "total", "sum", true).ok).toBe(true);
    const out = read(root, "src/K.java");
    expect(out).toContain("static int sum()");
    expect(out).toContain("return sum();");
    expect(out).toContain("int total = 2");
    expect(out).toContain("use(total)");
  }));
});

describe("check", () => {
  const pkg = (script: string) => ({ ...SAMPLE, "package.json": JSON.stringify({ name: "p", scripts: { test: script } }) });
  test("PASS is one line", () => withProject(pkg("node -e \"process.exit(0)\""), async (root) => {
    expect(runCheck(root, "test").text).toMatch(/^PASS test \(/);
  }));
  test("FAIL digest is capped, has the verdict and the symbol", () => withProject(pkg("node -e \"console.error('Error: boom at src/auth/token.ts:3'); for(let i=0;i<400;i++)console.log('noise '+i); process.exit(1)\""), async (root) => {
    await init({ root });
    const r = runCheck(root, "test", 120);
    expect(r.ok).toBe(false);
    expect(r.text).toContain("FAIL test exit 1");
    expect(r.text).toContain("src/auth/token.ts:signToken");
    expect(r.text.length).toBeLessThan(700);
  }));
  test("guards: unknown script, missing script", () => withProject(SAMPLE, async (root) => {
    expect(runCheck(root, "rm -rf").ok).toBe(false);
    expect(runCheck(root, "test").text).toContain("no \"test\" script");
  }));
});

describe("batch", () => {
  test("applies all ops in order", () => ready(async (root) => {
    const r = runBatch(root, [{ op: "replace", path: "src/auth/token.ts", old: "3600", new: "60" }, { op: "rename", from: "findUser", to: "getUser" }]);
    expect(r.ok).toBe(true);
    expect(read(root, "src/auth/token.ts")).toContain("= 60");
    expect(read(root, "src/db/users.ts")).toContain("getUser");
  }));
  test("one failure restores every touched file", () => ready(async (root) => {
    const a = read(root, "src/auth/token.ts"), b = read(root, "src/db/users.ts");
    const r = runBatch(root, [{ op: "replace", path: "src/auth/token.ts", old: "3600", new: "60" }, { op: "rename", from: "findUser", to: "getUser" }, { op: "replace", path: "src/auth/token.ts", old: "zzz-missing", new: "x" }]);
    expect(r.ok).toBe(false);
    expect(r.text).toContain("op 3");
    expect(read(root, "src/auth/token.ts")).toBe(a);
    expect(read(root, "src/db/users.ts")).toBe(b);
  }));
  test("input guards", () => ready(async (root) => {
    expect(runBatch(root, []).ok).toBe(false);
    expect(runBatch(root, "x").ok).toBe(false);
    expect(runBatch(root, [{ op: "wat" }]).text).toContain("unknown op");
    expect(runBatch(root, Array(51).fill({ op: "edit" })).ok).toBe(false);
  }));
});

describe("mcp ops", () => {
  test("refs, rename dry-run vs apply, batch", () => ready(async (root) => {
    expect((await handleTool("tome_refs", { name: "findUser" }, root)).text).toContain("findUser:");
    expect((await handleTool("tome_rename", { from: "findUser", to: "getUser" }, root)).ack).toContain("dry-run");
    expect(read(root, "src/db/users.ts")).toContain("findUser");
    expect((await handleTool("tome_rename", { from: "findUser", to: "getUser", apply: true }, root)).ack).toContain("ok rename");
    expect((await handleTool("tome_batch", { ops: [{ op: "replace", path: "src/auth/token.ts", old: "3600", new: "5" }] }, root)).ok).toBe(true);
    expect((await handleTool("tome_batch", { ops: [] }, root)).error).toBeDefined();
    expect((await handleTool("tome_check", { script: "bogus" }, root)).ok).toBe(false);
  }));
});
