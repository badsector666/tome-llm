import { describe, test, expect } from "bun:test";
import { writeFileSync, readFileSync, rmSync, statSync } from "fs";
import { init } from "../src/snapshot/init.ts";
import { update } from "../src/snapshot/update.ts";
import { loadSnapshot, saveSnapshot } from "../src/snapshot/store.ts";
import { getSnapshotPath } from "../src/snapshot/paths.ts";
import { FileInfo, mayMatch } from "../src/core/score.ts";
import { matchWord, wordsOf, queryTokens } from "../src/core/query.ts";
import { rankScored } from "../src/core/rank.ts";
import { withProject, SAMPLE } from "./helpers.ts";

describe("snapshot cache", () => {
  test("the same object is returned until the file changes; external edits and deletes are seen", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const a = loadSnapshot(root)!;
      expect(loadSnapshot(root)).toBe(a); // no re-parse
      const p = getSnapshotPath(root);
      const edited = JSON.parse(readFileSync(p, "utf8"));
      edited.hash = "externally-edited";
      writeFileSync(p, JSON.stringify(edited));
      expect(loadSnapshot(root)!.hash).toBe("externally-edited"); // same size or not, a rewrite is noticed
      rmSync(p);
      expect(loadSnapshot(root)).toBeNull();
    }));

  test("saving makes the saved object the cached one, and a corrupt file is not served from cache", () =>
    withProject(SAMPLE, async (root) => {
      const snap = await init({ root });
      saveSnapshot(root, { ...snap, hash: "saved" });
      expect(loadSnapshot(root)!.hash).toBe("saved");
      writeFileSync(getSnapshotPath(root), "{broken");
      expect(loadSnapshot(root)).toBeNull();
    }));

  test("an update that changes nothing keeps the snapshot file untouched", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const before = statSync(getSnapshotPath(root), { bigint: true });
      const { changed, snap } = await update({ root });
      const after = statSync(getSnapshotPath(root), { bigint: true });
      expect(changed).toEqual([]);
      expect(after.mtimeNs).toBe(before.mtimeNs);
      expect(snap).toBe(loadSnapshot(root)!);
    }));
});

describe("ranking pre-filter is a necessary condition for a match", () => {
  const VOCAB = ["token", "tokens", "entry", "entries", "implement", "implementation", "process", "status", "cache", "caches", "query", "queries", "id", "db", "io", "ui", "sha256", "parse", "parser", "parsing", "get", "set", "x", "run", "runner"];
  const rnd = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  test("whenever a token matches some word of a file, mayMatch is true (10k random files × tokens)", () => {
    const r = rnd(7);
    const pick = () => VOCAB[Math.floor(r() * VOCAB.length)];
    const camel = (w: string) => w[0].toUpperCase() + w.slice(1);
    for (let i = 0; i < 10000; i++) {
      const names = Array.from({ length: 1 + Math.floor(r() * 4) }, () => pick() + camel(pick()));
      const f = new FileInfo(`src/${pick()}/${pick()}-${pick()}.ts`, names);
      const token = queryTokens(pick() + " " + pick())[0];
      if (!token) continue;
      const matches = matchWord(token, [...f.words]) > 0;
      if (matches && !mayMatch(f, [token])) expect(`${token} vs ${[...f.words].join(",")}`).toBe("a pre-filter hit");
    }
  });

  test.skipIf(process.env.TOME_FAST === "1")("pre-filtered ranking equals brute-force ranking (same paths, same scores) on a random project", () => {
    const r = rnd(11);
    const pick = () => VOCAB[Math.floor(r() * VOCAB.length)];
    const camel = (w: string) => w[0].toUpperCase() + w.slice(1);
    const files: Record<string, string> = {};
    for (let i = 0; i < 150; i++) {
      const fns = Array.from({ length: 1 + Math.floor(r() * 5) }, (_, k) => `export function ${pick()}${camel(pick())}${i}x${k}() {\n  return ${k};\n}`);
      files[`src/${pick()}/${pick()}-${pick()}-${i}.ts`] = `import { z } from "../${pick()}.ts";\n${fns.join("\n")}\n`;
    }
    return withProject(files, async (root) => {
      const snap = await init({ root });
      const seeds = Object.keys(snap.tree).filter((k) => snap.tree[k].kind === "file").slice(0, 3);
      for (let i = 0; i < 120; i++) {
        const q = [pick(), pick(), r() < 0.3 ? "how does the" : "", r() < 0.2 ? camel(pick()) + camel(pick()) : ""].join(" ").trim();
        for (const seed of [[], seeds]) {
          const fast = rankScored(snap, q, seed, [], 10, new Set(), true);
          const brute = rankScored(snap, q, seed, [], 10, new Set(), false);
          if (JSON.stringify(fast) !== JSON.stringify(brute)) expect(JSON.stringify(fast)).toBe(JSON.stringify(brute));
        }
      }
    });
  });

  test("index words are lazy but identical to eager ones", () => {
    const f = new FileInfo("src/core/rank-paths.ts", ["rankPaths", "Scored"]);
    expect([...f.words].sort()).toEqual([...new Set([...wordsOf("src/core/rank-paths.ts"), ...wordsOf("rankPaths"), ...wordsOf("Scored")])].sort());
    expect(f.stemWords).toEqual(["rank", "path"]);
  });
});
