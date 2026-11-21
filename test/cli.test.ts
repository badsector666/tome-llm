import { describe, test, expect } from "bun:test";
import { execFileSync } from "child_process";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { parseArgs } from "../src/cli/args.ts";
import { init } from "../src/snapshot/init.ts";
import { withProject, SAMPLE } from "./helpers.ts";

const MAIN = join(dirname(fileURLToPath(import.meta.url)), "../src/cli/main.ts");

describe("parseArgs", () => {
  test("flag values never leak into the query", () => {
    const a = parseArgs(["focus", "auth", "--budget", "600", "--json", "login"]);
    expect(a.cmd).toBe("focus");
    expect(a.positional).toEqual(["auth", "login"]);
    expect(a.num("--budget", 800)).toBe(600);
    expect(a.has("--json")).toBe(true);
    expect(a.has("--receipt")).toBe(false);
  });

  test("supports --budget=N", () => {
    expect(parseArgs(["cascade", "--budget=250"]).num("--budget", 900)).toBe(250);
  });

  test("bad or missing numbers fall back to the default", () => {
    expect(parseArgs(["focus", "--budget", "abc"]).num("--budget", 800)).toBe(800);
    expect(parseArgs(["focus", "--budget"]).num("--budget", 800)).toBe(800);
    expect(parseArgs(["focus", "--budget", "-5"]).num("--budget", 800)).toBe(800);
  });

  test("defaults to status", () => {
    expect(parseArgs([]).cmd).toBe("status");
  });
});

describe("tome CLI", () => {
  test("`focus login --budget 300 --json` searches for 'login', not 'login 300'", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const out = execFileSync(process.execPath, [MAIN, "focus", "login", "--budget", "300", "--json"], {
        cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
      });
      const json = JSON.parse(out);
      expect(json.receipt.query).toBe("login");
      expect(json.receipt.budget).toBe(300);
      expect(json.usedTokens).toBeLessThanOrEqual(300);
    }));

  test("`slice` prints a symbol body", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const out = execFileSync(process.execPath, [MAIN, "slice", "src/auth/token.ts:signToken"], {
        cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
      });
      expect(out.includes("signToken")).toBe(true);
      expect(out.includes("verifyToken")).toBe(false);
    }));

  test("`cascade --plan` runs a custom JSON definition", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const { writeFileSync } = await import("fs");
      writeFileSync(join(root, "plan.json"), JSON.stringify({
        id: "review", purpose: "review auth", totalBudget: 200,
        phases: [
          { id: "map", goal: "map the area", budget: 80, query: "login token" },
          { id: "detail", goal: "read the code", budget: 120, query: "login token", bodies: true },
        ],
      }));
      const out = execFileSync(process.execPath, [MAIN, "cascade", "--plan", "plan.json", "--json"], {
        cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
      });
      const json = JSON.parse(out);
      expect(json.id).toBe("review");
      expect(json.phases.map((p: any) => p.id)).toEqual(["map", "detail"]);
      expect(json.usedTokens).toBeLessThanOrEqual(200);
    }));
});
