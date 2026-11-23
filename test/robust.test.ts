import { describe, test, expect } from "bun:test";
import { writeFileSync, readFileSync, readdirSync, mkdirSync, utimesSync, existsSync } from "fs";
import { join } from "path";
import { spawnSync } from "child_process";
import { dirname } from "path";
import { fileURLToPath } from "url";
import { init } from "../src/snapshot/init.ts";
import { loadSnapshot, isSnapshot } from "../src/snapshot/store.ts";
import { getSnapshotPath, getTomeDir } from "../src/snapshot/paths.ts";
import { writeAtomic, sweepStaleTmp, withLock } from "../src/snapshot/fsutil.ts";
import { loadHistory, pushHistory, recentFocusPaths } from "../src/core/history.ts";
import { positionString } from "../src/core/focus.ts";
import { withProject, SAMPLE } from "./helpers.ts";

const MAIN = join(dirname(fileURLToPath(import.meta.url)), "../src/cli/main.ts");

describe("snapshot shape validation", () => {
  const bad: [string, unknown][] = [["null", null], ["array", []], ["empty object", {}], ["wrong types", { tree: 5, symbols: [], imports: null, hash: 7, root: "r", stats: 1 }], ["string", "x"], ["missing stats", { hash: "h", root: "r", tree: {}, symbols: {}, imports: {} }]];
  for (const [name, value] of bad) test(`rejects ${name}`, () => expect(isSnapshot(value)).toBe(false));

  test("accepts a real snapshot; loadSnapshot returns null for valid-JSON-but-wrong-shape files", () =>
    withProject(SAMPLE, async (root) => {
      const snap = await init({ root });
      expect(isSnapshot(JSON.parse(JSON.stringify(snap)))).toBe(true);
      for (const [, value] of bad) {
        writeFileSync(getSnapshotPath(root), JSON.stringify(value));
        expect(loadSnapshot(root)).toBeNull();
      }
    }));

  test("the CLI reports a malformed snapshot in one line, without a stack trace", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      writeFileSync(getSnapshotPath(root), "{}");
      for (const cmd of [["status"], ["focus", "login"], ["cascade", "login"], ["position"]]) {
        const x = spawnSync(process.execPath, [MAIN, ...cmd], { cwd: root, encoding: "utf8" });
        expect(x.status).toBe(1);
        expect(/\n\s+at |TypeError|SyntaxError/.test(x.stderr + x.stdout)).toBe(false);
      }
      const fixed = spawnSync(process.execPath, [MAIN, "update"], { cwd: root, encoding: "utf8" });
      expect(fixed.status).toBe(0);
      expect(loadSnapshot(root)).not.toBeNull();
    }), 30_000);
});

describe("history is sanitized, atomic and serialised", () => {
  const put = (root: string, value: unknown) => { mkdirSync(getTomeDir(root), { recursive: true }); writeFileSync(join(getTomeDir(root), "history.json"), typeof value === "string" ? value : JSON.stringify(value)); };

  test("malformed entries are dropped, bad focus items filtered, nothing throws", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      put(root, [null, 1, "x", { focus: 5 }, { ts: 1, snapshotHash: "h", focus: [1, null, "a.ts", {}] }, { focus: ["b.ts"], query: 7 }]);
      const h = loadHistory(root);
      expect(h.map((e) => e.focus)).toEqual([["a.ts"], ["b.ts"]]);
      expect(h[1].query).toBeUndefined();
      expect(recentFocusPaths(root, 3).sort()).toEqual(["a.ts", "b.ts"]);
      expect(positionString(root).startsWith("tome:")).toBe(true);
      for (const junk of ["", "[", "{}", "null", "\u0000"]) { put(root, junk); expect(loadHistory(root)).toEqual([]); }
    }));

  test("pushHistory keeps the newest 12 and leaves no temp files", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      for (let i = 0; i < 30; i++) pushHistory(root, { ts: i, snapshotHash: "h", focus: [`f${i}.ts`] });
      const h = loadHistory(root);
      expect(h.length).toBe(12);
      expect(h[11].focus).toEqual(["f29.ts"]);
      expect(readdirSync(getTomeDir(root)).filter((f) => f.endsWith(".tmp") || f.endsWith(".lock"))).toEqual([]);
    }));
});

describe("file helpers", () => {
  test("writeAtomic replaces content and leaves no temp file", () =>
    withProject({}, async (root) => {
      const f = join(root, ".tome", "a.json");
      writeAtomic(f, "1");
      writeAtomic(f, "22");
      expect(readFileSync(f, "utf8")).toBe("22");
      expect(readdirSync(join(root, ".tome"))).toEqual(["a.json"]);
    }));

  test("sweepStaleTmp removes temp files of dead processes only", () =>
    withProject({}, async (root) => {
      const dir = join(root, ".tome");
      mkdirSync(dir, { recursive: true });
      const live = process.ppid || 1; // a process that certainly exists
      for (const n of ["snapshot.json.2147483646.tmp", `snapshot.json.${live}.tmp`, `snapshot.json.${process.pid}.tmp`, "keep.json", "notes.tmp"]) writeFileSync(join(dir, n), "x");
      sweepStaleTmp(dir);
      expect(readdirSync(dir).sort()).toEqual(["keep.json", "notes.tmp", `snapshot.json.${live}.tmp`, `snapshot.json.${process.pid}.tmp`].sort());
    }));

  test("saving a snapshot sweeps temp files left by killed writers", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      writeFileSync(join(getTomeDir(root), "snapshot.json.2147483646.tmp"), "half a snapshot");
      await init({ root, force: true });
      expect(readdirSync(getTomeDir(root)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    }));

  test("withLock releases after a throw, breaks stale locks, and still runs when contended past the timeout", () =>
    withProject({}, async (root) => {
      const lock = join(root, "x.lock");
      expect(() => withLock(lock, () => { throw new Error("boom"); })).toThrow();
      expect(existsSync(lock)).toBe(false);

      mkdirSync(lock);
      const old = new Date(Date.now() - 60_000);
      utimesSync(lock, old, old); // a holder that died a minute ago
      expect(withLock(lock, () => "ran")).toBe("ran");
      expect(existsSync(lock)).toBe(false);

      mkdirSync(lock); // a live holder that never lets go
      expect(withLock(lock, () => "ran anyway", 60)).toBe("ran anyway");
      expect(existsSync(lock)).toBe(true); // we did not take it, so we must not delete it
    }));
});
