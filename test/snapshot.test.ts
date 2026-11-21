import { describe, test, expect } from "bun:test";
import { readFileSync, writeFileSync, rmSync, mkdirSync } from "fs";
import { execFileSync } from "child_process";
import { join } from "path";
import { detect } from "../src/snapshot/detect.ts";
import { init } from "../src/snapshot/init.ts";
import { update } from "../src/snapshot/update.ts";
import { getSnapshotPath } from "../src/snapshot/paths.ts";
import { hashString } from "../src/snapshot/hash.ts";
import { SNAPSHOT_SCHEMA } from "../src/snapshot/build.ts";
import { withProject, SAMPLE } from "./helpers.ts";

describe("hash", () => {
  test("stable and input-sensitive", async () => {
    expect(await hashString("hello")).toBe(await hashString("hello"));
    expect(await hashString("hello")).not.toBe(await hashString("hellp"));
  });
});

describe("init", () => {
  test("builds a snapshot and adds .tome to an existing .gitignore", () =>
    withProject({ ...SAMPLE, ".gitignore": "node_modules/\n" }, async (root) => {
      expect(detect(root).ready).toBe(false);
      const snap = await init({ root });
      expect(snap.stats.files).toBe(5);
      expect(snap.symbols["src/auth/token.ts:signToken"]).toBeTruthy();
      expect(detect(root).ready).toBe(true);
      expect(readFileSync(join(root, ".gitignore"), "utf8").includes(".tome")).toBe(true);
    }));

  test("only code files get symbols and imports (prose saying 'class members' is not a class)", () =>
    withProject({ ...SAMPLE, "docs/notes.md": "The class members are listed below.\nimport x from 'tome'\n", "data.json": '{"class Foo": 1}' }, async (root) => {
      const snap = await init({ root });
      expect(Object.keys(snap.symbols).filter((k) => k.startsWith("docs/") || k.startsWith("data.json"))).toEqual([]);
      expect(snap.imports["docs/notes.md"]).toEqual([]);
      expect(snap.symbols["src/auth/token.ts:signToken"]).toBeTruthy();
    }));

  test("second init without force returns the existing snapshot", () =>
    withProject(SAMPLE, async (root) => {
      const a = await init({ root });
      const b = await init({ root });
      expect(b.created).toBe(a.created);
    }));

  test("a corrupt snapshot is reported, then rebuilt by init", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      writeFileSync(getSnapshotPath(root), "{not json");
      expect(detect(root).ready).toBe(false);
      expect(detect(root).message.includes("Corrupt")).toBe(true);
      await init({ root });
      expect(detect(root).ready).toBe(true);
    }));
});

describe("update", () => {
  test("reports changed, added and deleted files; keeps untouched symbols", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      writeFileSync(join(root, "src/auth/token.ts"), "export function signToken(id: string, salt: string) {\n  return id + salt;\n}\n");
      writeFileSync(join(root, "src/new.ts"), "export const fresh = () => 1;\n");
      rmSync(join(root, "src/util/format.ts"));

      const { snap, changed, mode } = await update({ root });
      expect(mode).toBe("incremental");
      expect(changed).toContain("src/auth/token.ts");
      expect(changed).toContain("src/new.ts");
      expect(changed).toContain("src/util/format.ts (deleted)");
      expect(snap.symbols["src/auth/token.ts:verifyToken"]).toBeUndefined();
      expect(snap.symbols["src/new.ts:fresh"]).toBeTruthy();
      expect(snap.symbols["src/util/format.ts:pad"]).toBeUndefined();
      expect(snap.symbols["src/db/users.ts:findUser"]).toBeTruthy();
    }));

  test("a same-size rewrite with the mtime restored exactly (touch -r, rsync -t, cp -p) is still noticed", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const f = join(root, "src/auth/token.ts");
      const ref = join(root, "ref.tmp");
      writeFileSync(ref, "");
      try { execFileSync("touch", ["-r", f, ref]); } catch { return; } // no touch(1) here
      const text = readFileSync(f, "utf8");
      writeFileSync(f, text.replace("signToken", "signTokeX")); // same size, different content
      execFileSync("touch", ["-r", ref, f]);
      rmSync(ref);
      const { snap, changed } = await update({ root });
      expect(changed).toContain("src/auth/token.ts");
      expect(snap.symbols["src/auth/token.ts:signTokeX"]).toBeTruthy();
      expect(snap.symbols["src/auth/token.ts:signToken"]).toBeUndefined();
    }));

  test("no changes → nothing changed and the same tree hash", () =>
    withProject(SAMPLE, async (root) => {
      const first = await init({ root });
      const { snap, changed } = await update({ root });
      expect(changed).toEqual([]);
      expect(snap.hash).toBe(first.hash);
      expect(snap.symbols["src/auth/login.ts:login"]).toBeTruthy();
    }));

  test("removed directories disappear from the tree", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      rmSync(join(root, "src/util"), { recursive: true });
      const { snap } = await update({ root });
      expect(snap.tree["src/util"]).toBeUndefined();
    }));

  test("dir children are wired", () =>
    withProject(SAMPLE, async (root) => {
      const snap = await init({ root });
      expect(snap.tree["src/auth"].children).toContain("src/auth/login.ts");
      expect(snap.tree["src"].children).toContain("src/auth");
    }));

  test("a snapshot from an older schema triggers a full rebuild", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const p = getSnapshotPath(root);
      const old = JSON.parse(readFileSync(p, "utf8"));
      old.schema = 1;
      writeFileSync(p, JSON.stringify(old));
      const { mode, snap } = await update({ root });
      expect(mode).toBe("full");
      expect(snap.schema).toBe(SNAPSHOT_SCHEMA);
    }));

  test("symlinks are not followed", () =>
    withProject(SAMPLE, async (root) => {
      const { symlinkSync } = await import("fs");
      try { symlinkSync(root, join(root, "loop")); } catch { return; } // skip where unsupported
      mkdirSync(join(root, "keep"), { recursive: true });
      const snap = await init({ root, force: true });
      expect(Object.keys(snap.tree).some((k) => k.startsWith("loop"))).toBe(false);
    }));
});
