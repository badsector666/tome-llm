import { describe, test, expect } from "bun:test";
import { mkdirSync, writeFileSync, symlinkSync, truncateSync, openSync, closeSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { execFileSync } from "child_process";
import { init } from "../src/snapshot/init.ts";
import { sliceSymbol } from "../src/core/slice.ts";
import { gitFileSet } from "../src/adapters/git.ts";
import { withProject, gitRepo, git, SAMPLE } from "./helpers.ts";

const names = (snap: { symbols: Record<string, { name: string }> }) => Object.values(snap.symbols).map((s) => s.name);

describe("hostile file systems", () => {
  test("slice cannot escape the root through a symlinked file or directory", () =>
    withProject(SAMPLE, async (root) => {
      const out = mkdtempSync(join(tmpdir(), "tome-out-"));
      writeFileSync(join(out, "secret.ts"), "export function SECRET() { return 1; }\n");
      try {
        symlinkSync(join(out, "secret.ts"), join(root, "src/linked.ts"));
        symlinkSync(out, join(root, "src/linkdir"));
      } catch { rmSync(out, { recursive: true, force: true }); return; } // symlinks unsupported here
      await init({ root });
      for (const ref of ["src/linked.ts", "src/linked.ts:SECRET", "src/linkdir/secret.ts", "src/linkdir/secret.ts:SECRET"]) {
        const r = sliceSymbol(root, ref, 200);
        expect(r.ok).toBe(false);
        expect(r.text).toBe("outside-root");
      }
      expect(sliceSymbol(root, "src/ok\0x.ts").text).toBe("invalid-path");
      rmSync(out, { recursive: true, force: true });
    }));

  test("symlinks are never followed during indexing (loops, links out of the tree)", () =>
    withProject(SAMPLE, async (root) => {
      try { symlinkSync(root, join(root, "src/loop")); } catch { return; }
      const snap = await init({ root, force: true });
      expect(Object.keys(snap.tree).some((k) => k.includes("loop"))).toBe(false);
    }));

  test("huge and binary 'source' files are listed but never read or parsed", () =>
    withProject({ "src/ok.ts": "export function okFn() {}\n" }, async (root) => {
      const big = join(root, "src/huge.ts");
      closeSync(openSync(big, "w"));
      truncateSync(big, 20 * 1024 * 1024); // sparse: costs nothing on disk
      writeFileSync(join(root, "src/bin.ts"), Buffer.concat([Buffer.from("export function fakeBinary() {}\n"), Buffer.alloc(3000, 0)]));
      const snap = await init({ root, force: true });
      expect(names(snap)).toEqual(["okFn"]);
      expect(snap.tree["src/huge.ts"].kind).toBe("file");
    }));

  test("source nested deeper than 12 levels is indexed", () =>
    withProject({ [`${Array.from({ length: 25 }, (_, i) => `d${i}`).join("/")}/deep.ts`]: "export function deepFn() {}\n" }, async (root) => {
      expect(names(await init({ root }))).toContain("deepFn");
    }));

  test("odd file names (space, colon, #, leading dash, unicode, quotes) index and slice", () => {
    const ODD = ["with space.ts", "colon:name.ts", "#hash.ts", "-dash.ts", "ünï-çødé.ts", "quote'\".ts", "back\\slash.ts"];
    // Windows forbids some of these characters in paths; test whatever the platform can create.
    const files: Record<string, string> = {};
    const usable: [string, number][] = [];
    ODD.forEach((n, i) => {
      if (process.platform === "win32" && /[:?*<>|"]/.test(n)) return; // colon is an NTFS stream separator, not a path character
      const dir = join(tmpdir(), `tome-odd-${i}-${Date.now()}`);
      try { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, n), "x"); rmSync(dir, { recursive: true, force: true }); }
      catch { return; }
      files[`odd/${n}`] = `export function oddFn${i}() {\n  return ${i};\n}\n`;
      usable.push([n, i]);
    });
    return withProject(files, async (root) => {
      const snap = await init({ root });
      usable.forEach(([n, i]) => {
        expect(names(snap)).toContain(`oddFn${i}`);
        for (const ref of [`odd/${n}:oddFn${i}`, `odd/${n}`]) expect(sliceSymbol(root, ref, 200).text).toContain(`oddFn${i}`);
      });
    });
  });
});

describe(".gitignore is honored inside a git work tree", () => {
  test("ignored files are not indexed; untracked, not-ignored files are", () => {
    const root = gitRepo({ ...SAMPLE, ".gitignore": "out/\n*.generated.ts\n", "out/gen.ts": "export function ignoredOut() {}\n", "src/a.generated.ts": "export function ignoredGen() {}\n" });
    return (async () => {
      try {
        writeFileSync(join(root, "src/untracked.ts"), "export function untrackedKept() {}\n");
        const snap = await init({ root, force: true });
        expect(names(snap)).toContain("untrackedKept");
        expect(names(snap)).toContain("signToken");
        expect(names(snap).filter((n) => n.startsWith("ignored"))).toEqual([]);
        expect(gitFileSet(root)!.has("out/gen.ts")).toBe(false);
      } finally { rmSync(root, { recursive: true, force: true }); }
    })();
  });

  test("outside a git work tree there is no file set and the plain walk is used", () =>
    withProject(SAMPLE, async (root) => {
      expect(gitFileSet(root)).toBeNull();
      expect((await init({ root })).stats.files).toBe(5);
    }));
});
