import { describe, test, expect } from "bun:test";
import { init } from "../src/snapshot/init.ts";
import { runCampaign } from "../src/campaign/run.ts";
import { defaultCascade } from "../src/campaign/plan.ts";
import { parseCascadeDef } from "../src/campaign/def.ts";
import { formatCampaignReceipt } from "../src/campaign/report.ts";
import { loadHistory } from "../src/core/history.ts";
import { pinBodies } from "../src/core/pin.ts";
import { withProject, SAMPLE } from "./helpers.ts";

describe("campaign / cascade", () => {
  test("default plan splits the budget across three passes", () => {
    const plan = defaultCascade("anything", 800);
    expect(plan.phases.map((p) => p.id)).toEqual(["survey", "select", "isolate"]);
    expect(plan.id).toBe("cascade");
    expect(plan.phases.reduce((n, p) => n + p.budget, 0)).toBe(800);
  });

  test("runs every pass under the total budget", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const r = runCampaign(root, defaultCascade("login token", 300))!;
      expect(r.phases.map((p) => p.id)).toEqual(["survey", "select", "isolate"]);
      expect(r.usedTokens).toBeLessThanOrEqual(300);
      expect(r.context.includes("campaign:cascade")).toBe(true);
      expect(formatCampaignReceipt(r).includes("isolate [open]")).toBe(true);
    }));

  test("writes exactly one history entry per cascade", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      runCampaign(root, defaultCascade("login", 300));
      expect(loadHistory(root).length).toBe(1);
    }));

  test("each pass seeds the next with the files it found", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const r = runCampaign(root, defaultCascade("login", 600))!;
      expect(r.position.focus).toContain("src/auth/login.ts");
    }));

  test("returns an empty result without a snapshot", () =>
    withProject(SAMPLE, async (root) => {
      const r = runCampaign(root, defaultCascade("x", 300))!;
      expect(r.phases.length).toBe(0);
      expect(r.position.snapshotHash).toBe("none");
    }));

  test("later passes add new files instead of repeating earlier ones", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const r = runCampaign(root, defaultCascade("login token users", 800))!;
      const headings = [...r.context.matchAll(/^(src\/[^\n]+\.ts)$/gm)].map((m) => m[1]);
      expect(headings.length).toBeGreaterThan(0);
      expect(new Set(headings).size).toBe(headings.length);
      expect(r.context.split("\n").filter((l) => l.startsWith("tome:")).length).toBe(1); // one header, not three
    }));

  test("the last pass delivers the body of the best-matching symbol", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const r = runCampaign(root, defaultCascade("sign token", 800))!;
      expect(r.context.includes("### src/auth/token.ts:signToken")).toBe(true);
      expect(r.context.includes('return id + ":" + TOKEN_TTL;')).toBe(true);
    }));

  test("never exceeds the total budget, at any budget (labels are accounted for)", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      for (const budget of [60, 120, 200, 300, 500, 900]) {
        const r = runCampaign(root, defaultCascade("login token", budget))!;
        expect(r.usedTokens).toBeLessThanOrEqual(budget);
      }
    }));

  test("a purpose with no usable words still completes", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      expect(runCampaign(root, defaultCascade("a", 300))!.usedTokens).toBeLessThanOrEqual(300);
    }));

  test("silent phases seed later passes but emit no text", () =>
    withProject(SAMPLE, async (root) => {
      await init({ root });
      const def = parseCascadeDef({
        id: "custom", purpose: "login",
        phases: [
          { id: "setup", goal: "find login", budget: 200, silent: true, expose: ["src/auth/login.ts"] },
          { id: "detail", goal: "sign token", budget: 300 },
        ],
      });
      const r = runCampaign(root, def)!;
      expect(r.phases.map((p) => p.id)).toEqual(["setup", "detail"]);
      expect(r.phases[0].silent).toBe(true);
      expect(r.context.includes("## setup:")).toBe(false);
      expect(r.context.includes("## detail:")).toBe(true);
      expect(r.position.focus).toContain("src/auth/login.ts");
    }));

  test("fullSkeleton appends complete skeletons of selected files", () =>
    withProject({
      "src/many.ts": Array.from({ length: 8 }, (_, i) => `export function step${i}() {}`).join("\n") + "\n",
    }, async (root) => {
      await init({ root });
      const def = parseCascadeDef({
        id: "full", purpose: "step", totalBudget: 1200, fullSkeleton: true,
        phases: [{ id: "survey", goal: "step", budget: 600 }],
      });
      const r = runCampaign(root, def)!;
      expect(r.context.includes("## full-skeleton")).toBe(true);
      for (let i = 0; i < 8; i++) expect(r.context.includes(`function step${i}()`)).toBe(true);
      expect(r.usedTokens).toBeLessThanOrEqual(1200);
    }));
});

describe("pin", () => {
  test("null without a snapshot; empty without query words; bounded by the budget", () =>
    withProject(SAMPLE, async (root) => {
      expect(pinBodies(root, "login", ["src/auth/login.ts"], 200)).toBeNull();
      await init({ root });
      expect(pinBodies(root, "the of", ["src/auth/login.ts"], 200)!.context).toBe("");
      const pin = pinBodies(root, "sign token", ["src/auth/token.ts", "src/auth/login.ts"], 120)!;
      expect(pin.used).toBeLessThanOrEqual(120);
      expect(pin.paths).toContain("src/auth/token.ts");
    }));
});
