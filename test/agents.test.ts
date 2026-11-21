import { describe, test, expect } from "bun:test";
import { writeFileSync, readFileSync, symlinkSync, lstatSync, existsSync, chmodSync, statSync, mkdtempSync, rmSync, readdirSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import { mergeBlock, BEGIN, END } from "../src/agents/merge.ts";
import { projectInfo, renderAgents, renderLlms } from "../src/agents/render.ts";
import { writeGuides } from "../src/agents/write.ts";
import { estimateTokens } from "../src/core/tokens.ts";
import { TOOLS } from "../src/adapters/mcp/definitions.ts";
import { withProject, SAMPLE } from "./helpers.ts";

const MAIN = join(dirname(fileURLToPath(import.meta.url)), "../src/cli/main.ts");
const BODY = "## Tome\nline one\nline two";
const strip = (t: string) => t.replace(new RegExp(`${BEGIN}[\\s\\S]*?${END}`, "g"), "");

describe("mergeBlock: a managed block inside a file the user owns", () => {
  test("creates a file with a header and the block", () => {
    const m = mergeBlock(null, BODY, "# Title");
    expect(m.action).toBe("created");
    expect(m.text).toBe(`# Title\n\n${BEGIN}\n${BODY}\n${END}\n`);
  });

  test("appends to existing content without touching a byte of it", () => {
    const user = "# My notes\n\nKeep this exactly.\n  indented\n";
    const m = mergeBlock(user, BODY);
    expect(m.action).toBe("appended");
    expect(m.text.startsWith(user)).toBe(true);
    expect(m.text.endsWith(`${END}\n`)).toBe(true);
  });

  test("a file without a trailing newline still gets a clean separation", () => {
    const m = mergeBlock("no newline at end", BODY);
    expect(m.text.startsWith("no newline at end\n\n" + BEGIN)).toBe(true);
  });

  test("is idempotent, and a stale block is replaced in place between the user's text", () => {
    const once = mergeBlock("before\n", BODY).text;
    expect(mergeBlock(once, BODY).action).toBe("unchanged");
    const edited = once.replace(BEGIN + "\n" + BODY, BEGIN + "\nOLD CONTENT") + "after the block\n";
    const m = mergeBlock(edited, BODY);
    expect(m.action).toBe("updated");
    expect(m.text).toContain(BODY);
    expect(m.text).not.toContain("OLD CONTENT");
    expect(strip(m.text)).toBe(strip(edited)); // everything outside the block is byte-identical
    expect(m.text.endsWith("after the block\n")).toBe(true);
  });

  test("keeps CRLF line endings and a BOM", () => {
    const m = mergeBlock("\uFEFFline\r\nother\r\n", BODY);
    expect(m.text.startsWith("\uFEFF")).toBe(true);
    expect(m.text.replace(/\r\n/g, "").includes("\n")).toBe(false); // no bare LF introduced
    expect(mergeBlock(m.text, BODY).action).toBe("unchanged");
  });

  test("duplicate blocks collapse into one; an unterminated marker is left alone with a warning", () => {
    const two = `a\n${BEGIN}\nold1\n${END}\nb\n${BEGIN}\nold2\n${END}\nc\n`;
    const m = mergeBlock(two, BODY);
    expect(m.text.split(BEGIN).length - 1).toBe(1);
    expect(strip(m.text).replace(/\n+/g, "\n")).toBe("a\nb\nc\n");

    const broken = `intro\n${BEGIN}\nuser deleted the end marker\n`;
    const r = mergeBlock(broken, BODY);
    expect(r.warning).toContain("unterminated");
    expect(r.text.startsWith(broken)).toBe(true);
    expect(mergeBlock(r.text, BODY).action).toBe("unchanged"); // and it is stable afterwards
  });

  test("a stray end marker with no begin is just text", () => {
    const m = mergeBlock(`${END}\nhello\n`, BODY);
    expect(m.action).toBe("appended");
    expect(m.text.startsWith(`${END}\nhello\n`)).toBe(true);
  });

  test("property: random user content is preserved and merging twice equals merging once (2000 cases)", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const PIECES = ["# h\n", "text ", "\n", "\r\n", "\n\n", "<!-- other -->", "<!-- tome:begi", "n -->", "tome:end", "`code`", "- [x](y)\n", "ünï ", "\t", "<!-- tome:end -->", "<!-- tome:begin -->"];
    for (let i = 0; i < 2000; i++) {
      const user = Array.from({ length: Math.floor(rnd() * 8) }, () => PIECES[Math.floor(rnd() * PIECES.length)]).join("");
      const once = mergeBlock(user, BODY).text;
      const twice = mergeBlock(once, BODY);
      if (twice.text !== once) expect(JSON.stringify(user)).toBe("a stable merge");
      if (!/<!-- tome:(begin|end) -->/.test(user) && !once.startsWith(user)) expect(JSON.stringify(user)).toBe("a preserved prefix");
    }
  });
});

describe("rendered content", () => {
  test("first-job guidance is complete, deterministic, and within a token budget", () =>
    withProject({ ...SAMPLE, "package.json": JSON.stringify({ name: "demo", description: "A demo", bin: { demo: "./src/cli.ts" }, scripts: { test: "bun test", build: "tsc", lint: "eslint .", evil: "rm -rf /" } }) }, async (root) => {
      const info = projectInfo(root);
      const a = renderAgents(info);
      for (const needle of ["tome status", "tome init", "tome task", "tome slice", "tome edit", "tome check", "tome help"]) expect(a).toContain(needle);
      for (const t of TOOLS) expect(a).toContain(t.name); // tool names come from the real definitions
      expect(a).toContain("`src/` — TypeScript");
      expect(a).toContain("`./src/cli.ts`");
      expect(a).toContain("`npm run test` → `bun test`".replace("npm", "bun"));
      expect(a).not.toContain("evil"); // only well-known scripts are listed
      expect(a).toBe(renderAgents(projectInfo(root))); // deterministic: no counts, times or hashes
      expect(estimateTokens(a)).toBeLessThanOrEqual(450);
      expect(estimateTokens(renderLlms(info))).toBeLessThanOrEqual(350);
      expect(renderLlms(info)).toContain("[AGENTS.md](AGENTS.md)");
    }));

  test("without a lockfile the runner follows what the scripts call", () =>
    withProject({ ...SAMPLE, "package.json": JSON.stringify({ scripts: { test: "bun test" } }) }, async (root) => {
      expect(projectInfo(root).runner).toBe("bun");
    }));

  test("package manager is detected from the lockfile; a broken package.json is survivable", () =>
    withProject({ ...SAMPLE, "package.json": "{ not json", "bun.lock": "" }, async (root) => {
      expect(projectInfo(root).runner).toBe("bun");
      expect(projectInfo(root).scripts).toEqual([]);
      expect(renderAgents(projectInfo(root))).toContain("tome status");
    }));
});

describe("writeGuides", () => {
  test("works on a fresh project with no index and no git; creates both files", () =>
    withProject(SAMPLE, async (root) => {
      const r = writeGuides(root);
      expect(r.map((x) => `${x.file}:${x.action}`)).toEqual(["AGENTS.md:created", "llms.txt:created"]);
      expect(readFileSync(join(root, "AGENTS.md"), "utf8")).toContain("tome task");
      expect(readFileSync(join(root, "llms.txt"), "utf8").startsWith("# ")).toBe(true);
      expect(writeGuides(root).map((x) => x.action)).toEqual(["unchanged", "unchanged"]);
    }));

  test("existing files are extended, never replaced; user text, file mode and unrelated files survive", () =>
    withProject({ ...SAMPLE, "AGENTS.md": "# Team rules\n\n- never push to main\n", "llms.txt": "# Mine\n\n> hand written\n\n## Docs\n- [x](y)\n", "NOTES.md": "untouched" }, async (root) => {
      chmodSync(join(root, "AGENTS.md"), 0o640);
      const before = statSync(join(root, "AGENTS.md")).mode & 0o777; // Windows only has a read-only bit, so the exact value is platform-specific
      writeGuides(root);
      const a = readFileSync(join(root, "AGENTS.md"), "utf8");
      expect(a.startsWith("# Team rules\n\n- never push to main\n")).toBe(true);
      expect(a).toContain("tome status");
      expect(readFileSync(join(root, "llms.txt"), "utf8").startsWith("# Mine\n\n> hand written\n\n## Docs\n- [x](y)\n")).toBe(true);
      expect(statSync(join(root, "AGENTS.md")).mode & 0o777).toBe(before);
      expect(readFileSync(join(root, "NOTES.md"), "utf8")).toBe("untouched");
      expect(readdirSync(root).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    }));

  test("a symlinked guide (CLAUDE.md-style) stays a symlink and its target is updated; links leaving the project are skipped", () => {
    const outside = mkdtempSync(join(tmpdir(), "tome-guide-out-"));
    writeFileSync(join(outside, "elsewhere.md"), "outside content\n");
    return withProject({ ...SAMPLE, "real.md": "# real\n" }, async (root) => {
      try { symlinkSync(join(root, "real.md"), join(root, "AGENTS.md")); symlinkSync(join(outside, "elsewhere.md"), join(root, "llms.txt")); } catch { rmSync(outside, { recursive: true, force: true }); return; }
      const r = writeGuides(root);
      expect(lstatSync(join(root, "AGENTS.md")).isSymbolicLink()).toBe(true);
      expect(readFileSync(join(root, "real.md"), "utf8")).toContain("tome status");
      expect(r.find((x) => x.file === "llms.txt")!.action).toBe("skipped");
      expect(readFileSync(join(outside, "elsewhere.md"), "utf8")).toBe("outside content\n");
      rmSync(outside, { recursive: true, force: true });
    });
  });

  test("--check and --print never write", () =>
    withProject({ ...SAMPLE, "AGENTS.md": "# mine\n" }, async (root) => {
      const before = readFileSync(join(root, "AGENTS.md"), "utf8");
      expect(writeGuides(root, { check: true }).map((x) => x.action)).toEqual(["appended", "created"]);
      const printed = writeGuides(root, { print: true });
      expect(printed[0].text).toContain(BEGIN);
      expect(readFileSync(join(root, "AGENTS.md"), "utf8")).toBe(before);
      expect(existsSync(join(root, "llms.txt"))).toBe(false);
    }));

  test("CLI: agents writes, --check exits 1 when stale and 0 when current, --only limits files, init --agents does both", () =>
    withProject(SAMPLE, async (root) => {
      const run = (...a: string[]) => spawnSync(process.execPath, [MAIN, ...a], { cwd: root, encoding: "utf8" });
      expect(run("agents", "--check").status).toBe(1);
      expect(run("agents", "--only", "agents").status).toBe(0);
      expect(existsSync(join(root, "AGENTS.md"))).toBe(true);
      expect(existsSync(join(root, "llms.txt"))).toBe(false);
      expect(run("agents").status).toBe(0);
      expect(run("agents", "--check").status).toBe(0);
      rmSync(join(root, "AGENTS.md"));
      rmSync(join(root, "llms.txt"));
      const init = run("init", "--agents");
      expect(init.status).toBe(0);
      expect(existsSync(join(root, "AGENTS.md")) && existsSync(join(root, ".tome/snapshot.json"))).toBe(true);
    }), 30000);
});
