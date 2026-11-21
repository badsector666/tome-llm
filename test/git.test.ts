import { describe, test, expect } from "bun:test";
import { writeFileSync, mkdirSync, rmSync, appendFileSync } from "fs";
import { join } from "path";
import { gitDelta, gitLogPaths, parsePorcelainZ } from "../src/adapters/git.ts";
import { gitRepo, git, withProject, SAMPLE } from "./helpers.ts";

describe("git porcelain parsing", () => {
  test("keeps full paths, handles renames and spaces", () => {
    const out = " M src/a.ts\0R  new.ts\0old.ts\0?? my file.ts\0A  added.ts\0";
    expect(parsePorcelainZ(out)).toEqual(["src/a.ts", "new.ts", "my file.ts", "added.ts"]);
    expect(parsePorcelainZ("")).toEqual([]);
  });
});

describe("gitDelta", () => {
  test("not a repo → unavailable, never throws", () =>
    withProject(SAMPLE, (root) => {
      const d = gitDelta(root);
      expect(d.available).toBe(false);
      expect(d.changed).toEqual([]);
    }));

  test("clean repo → available, nothing changed", () => {
    const root = gitRepo(SAMPLE);
    try {
      const d = gitDelta(root);
      expect(d.available).toBe(true);
      expect(d.changed).toEqual([]);
      expect(d.message).toBe("clean");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("reports unstaged, staged, renamed and nested untracked files with intact paths", () => {
    const root = gitRepo(SAMPLE);
    try {
      appendFileSync(join(root, "src/auth/token.ts"), "// edit\n"); // " M"
      git(root, "mv", "src/util/format.ts", "src/util/fmt.ts"); // "R "
      mkdirSync(join(root, "extra/deep"), { recursive: true });
      writeFileSync(join(root, "extra/deep/new file.ts"), "export const a = 1;\n"); // "??"
      const { changed } = gitDelta(root);
      expect(changed).toContain("src/auth/token.ts");
      expect(changed).toContain("src/util/fmt.ts");
      expect(changed).toContain("extra/deep/new file.ts");
      expect(changed.some((p) => p === "rc/auth/token.ts")).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("gitLogPaths lists files from recent commits", () => {
    const root = gitRepo(SAMPLE);
    try {
      expect(gitLogPaths(root, 5)).toContain("src/auth/login.ts");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
