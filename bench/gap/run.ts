// Gap benchmark: for each query, does `tome focus` deliver the truth file(s)? rank, tokens, vs naive grep baseline.
import { readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
const [, , repo, tomeMain, budgetArg] = process.argv;
const budget = budgetArg || "600";
const qs = JSON.parse(readFileSync(new URL(process.env.QFILE || "./queries.json", import.meta.url), "utf8"));
const run = (args: string[]) => spawnSync("bun", [tomeMain, ...args], { cwd: repo, encoding: "utf8" }).stdout;
let hit1 = 0, hitAny = 0, allTruth = 0, rr = 0, tokSum = 0;
const rows: string[] = [];
for (const { q, truth } of qs) {
  rmSync(repo + "/.tome/history.json", { force: true }); // each query starts from a clean cursor
  const out = run(["focus", q, "--budget", budget, "--json"]);
  let paths: string[] = [], tokens = 0;
  try { const j = JSON.parse(out); tokens = j.usedTokens ?? 0;
    paths = String(j.context).split("\n\n").slice(1).map((b: string) => b.split("\n")[0]).filter((l: string) => /^[\w./@+-]+\.\w+$/.test(l)); } catch {}
  const ranks = truth.map((t: string) => paths.indexOf(t));
  const first = ranks.filter((r: number) => r >= 0).sort((a: number, b: number) => a - b)[0];
  if (first === 0) hit1++;
  if (first !== undefined) { hitAny++; rr += 1 / (first + 1); }
  if (ranks.every((r: number) => r >= 0)) allTruth++;
  tokSum += tokens;
  rows.push(`${first === undefined ? "MISS" : "#" + (first + 1)}\t${q}\t[${paths.slice(0, 3).join(", ")}]`);
}
console.log(rows.join("\n"));
const n = qs.length;
console.log(`\nN=${n} top1=${hit1}/${n} any=${hitAny}/${n} allTruth=${allTruth}/${n} MRR=${(rr / n).toFixed(3)} avgTokens=${Math.round(tokSum / n)}`);
