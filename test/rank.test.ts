import { describe, test, expect } from "bun:test";
import { init } from "../src/snapshot/init.ts";
import { rankPaths, rankScored, makeTiebreak } from "../src/core/rank.ts";
import { resolveImport } from "../src/core/imports.ts";
import { withProject, SAMPLE } from "./helpers.ts";

describe("rank: conversational queries", () => {
  const files = {
    "src/history.ts": "export function pushHistory() {}\nexport function loadHistory() {}\n",
    "src/init.ts": "export function init() {}\n",
    "src/login.ts": "export function login() {}\n",
    "src/pack.ts": "export function trimToFit() {}\nexport function packContext() {}\n",
    "src/fit.ts": "export function fitness() {}\n",
    "src/build.ts": "export function symbolsByPath() {}\n",
    "src/paths.ts": "export function joinPaths() {}\n",
    "src/token.ts": "export function signToken() {}\n",
  };

  test("filler words ('is', 'in', 'how does … work') do not pull in files that merely contain them", () =>
    withProject(files, async (root) => {
      const snap = await init({ root });
      for (const q of ["where is login implemented", "how does login work", "fix a bug in login"]) {
        expect(rankPaths(snap, q)[0]).toBe("src/login.ts");
      }
      expect(rankPaths(snap, "where is login implemented")).not.toContain("src/history.ts");
    }));

  test("a multi-word query finds the identifier it spells, ahead of a file named like one word of it", () =>
    withProject(files, async (root) => {
      const snap = await init({ root });
      expect(rankPaths(snap, "trim to fit")[0]).toBe("src/pack.ts");
      expect(rankPaths(snap, "trimToFit")[0]).toBe("src/pack.ts");
      expect(rankPaths(snap, "symbols by path")[0]).toBe("src/build.ts");
    }));

  test("plurals match", () =>
    withProject(files, async (root) => {
      const snap = await init({ root });
      expect(rankPaths(snap, "sign tokens")[0]).toBe("src/token.ts");
    }));
});

describe("rank", () => {
  test("filename and symbol matches come first", () =>
    withProject(SAMPLE, async (root) => {
      const snap = await init({ root });
      expect(rankPaths(snap, "token")[0]).toBe("src/auth/token.ts");
      expect(rankPaths(snap, "findUser")[0]).toBe("src/db/users.ts");
    }));

  test("files imported by a match are pulled in", () =>
    withProject(SAMPLE, async (root) => {
      const snap = await init({ root });
      const ranked = rankPaths(snap, "login");
      expect(ranked[0]).toBe("src/auth/login.ts");
      expect(ranked).toContain("src/auth/token.ts");
      expect(ranked).toContain("src/db/users.ts");
    }));

  test("with a query, unrelated files are not used as filler", () =>
    withProject(SAMPLE, async (root) => {
      const snap = await init({ root });
      const ranked = rankPaths(snap, "login");
      expect(ranked).not.toContain("src/util/format.ts");
      expect(ranked).not.toContain("README.md");
    }));

  test("scores are sorted descending and seeds win", () =>
    withProject(SAMPLE, async (root) => {
      const snap = await init({ root });
      const scored = rankScored(snap, "", ["src/util/format.ts"]);
      expect(scored[0].path).toBe("src/util/format.ts");
      for (let i = 1; i < scored.length; i++) expect(scored[i - 1].score >= scored[i].score).toBe(true);
    }));

  test("hub files imported by many matches don't outrank direct matches", () =>
    withProject({
      "src/api/users.ts": 'import { T } from "../shared.ts";\nexport function users() {}\n',
      "src/api/users-admin.ts": 'import { T } from "../shared.ts";\nexport function usersAdmin() {}\n',
      "src/api/users-export.ts": 'import { T } from "../shared.ts";\nexport function usersExport() {}\n',
      "src/api/users-sync.ts": 'import { T } from "../shared.ts";\nexport function usersSync() {}\n',
      "src/shared.ts": "export type T = string;\n",
    }, async (root) => {
      const snap = await init({ root });
      const ranked = rankPaths(snap, "users");
      expect(ranked.indexOf("src/shared.ts")).toBe(ranked.length - 1); // present, but last
    }));

  test("bare package imports never resolve to local files", () =>
    withProject({ ...SAMPLE, "src/path.ts": "export const p = 1;\n" }, async (root) => {
      const snap = await init({ root });
      expect(resolveImport(snap, "src/auth/login.ts", "path")).toBeNull();
      expect(resolveImport(snap, "src/auth/login.ts", "./token.ts")).toBe("src/auth/token.ts");
      expect(resolveImport(snap, "src/auth/login.ts", "./token.js")).toBe("src/auth/token.ts");
    }));
});

describe("rank: same-name tiebreaks", () => {
  const file = (path: string) => ({ path, kind: "file" as const, hash: "", size: 0 });
  const sym = (path: string, name: string) => ({ path, name, kind: "fn" as const, sig: `function ${name}()`, start: 1, end: 1 });
  const snap = {
    root: "", created: 0, hash: "x",
    tree: {
      "src/a/parse.ts": file("src/a/parse.ts"),
      "src/a/token.ts": file("src/a/token.ts"),
      "src/b/parse.ts": file("src/b/parse.ts"),
      "src/query.ts": file("src/query.ts"),
    },
    symbols: {
      "src/a/parse.ts:parseToken": sym("src/a/parse.ts", "parseToken"),
      "src/a/token.ts:signToken": sym("src/a/token.ts", "signToken"),
      "src/b/parse.ts:parseToken": sym("src/b/parse.ts", "parseToken"),
      "src/b/parse.ts:Parser.parseToken": sym("src/b/parse.ts", "Parser.parseToken"),
    },
    imports: { "src/query.ts": ["./a/parse.ts"] },
    stats: { files: 4, symbols: 4, bytes: 0 },
  };

  test("each deterministic signal prefers the better candidate", () => {
    const tie = makeTiebreak(snap, ["parse", "token"], new Set(["src/query.ts"]));
    expect(tie("src/a/parse.ts", "parseToken")).toBeGreaterThan(tie("src/b/parse.ts", "parseToken")); // imported by queried area + sibling token.ts
    expect(tie("src/b/parse.ts", "parseToken")).toBeGreaterThan(tie("src/b/parse.ts", "Parser.parseToken")); // shallower scope
    expect(tie("src/b/parse.ts", "parseToken")).toBeGreaterThan(tie("src/b/parse.ts")); // definition over mention
    expect(tie("src/a/parse.ts", "parseToken")).toBeLessThanOrEqual(3); // bounded: never swamps a real score gap
  });

  test("hit@1: a same-named symbol next to the file another query word names wins", () =>
    withProject({
      "src/auth/parse.ts": "export function parseToken() {}\n",
      "src/util/parse.ts": "export function parseToken() {}\n",
      "src/util/token.ts": "export function signToken() {}\n",
    }, async (root) => {
      const snap = await init({ root });
      expect(rankPaths(snap, "parse token")[0]).toBe("src/util/parse.ts");
    }));

  test("hit@1: a same-named symbol imported by the queried area wins", () =>
    withProject({
      "src/auth/session.ts": "export function createSession() {}\n",
      "src/legacy/session.ts": "export function createSession() {}\n",
      "src/entry.ts": "import { createSession } from \"./auth/session.ts\";\nexport const start = createSession;\n",
    }, async (root) => {
      const snap = await init({ root });
      expect(rankPaths(snap, "create session", ["src/entry.ts"])[0]).toBe("src/auth/session.ts");
    }));
});
