/**
 * Round 11 — diff-aware focus, ground truth by construction: insert one comment line inside a random declaration (JS and Python,
 * declarations from the AST oracles) and check `materializeDiff` names exactly that symbol, delivers its body, and is fast.
 *   node bench/stress/round11-diff.mjs [edits-per-codebase=80] [dir ...]
 */
import fs from "fs"; import os from "os"; import path from "path";
import { execFileSync } from "child_process";
import { load, Report, timeLimit } from "./lib.mjs";
import { declarations } from "../oracle/oracle.mjs";

const T = await load();
const r = new Report("round 11: diff-aware focus");
const N = Number(process.argv[2] || 80);
const purelib = execFileSync("python3", ["-c", "import sysconfig;print(sysconfig.get_paths()['purelib'])"], { encoding: "utf8" }).trim();
const dirs = process.argv.slice(3).length ? process.argv.slice(3) : ["/usr/lib/node_modules/npm/lib", path.join(purelib, "jinja2"), path.join(purelib, "click")].filter((d) => fs.existsSync(d));
const sh = (cwd, ...a) => execFileSync(a[0], a.slice(1), { cwd, stdio: "ignore", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
let seed = 31; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : "-") + "%";
const p95 = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)] ?? 0;

for (const src of dirs) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tome-r11-"));
  execFileSync("cp", ["-r", src + "/.", root]);
  fs.rmSync(path.join(root, "__pycache__"), { recursive: true, force: true });
  sh(root, "git", "init", "-q"); sh(root, "git", "add", "-A"); sh(root, "git", "commit", "-qm", "base");
  await T.init({ root, force: true });
  const all = declarations(root);
  const count = {}; for (const d of all) count[`${d.path}|${d.owner ?? ""}.${d.name}`] = (count[`${d.path}|${d.owner ?? ""}.${d.name}`] || 0) + 1;
  const pool = all.filter((d) => (d.kind === "fn" || d.kind === "method") && d.end - d.start >= 2 && count[`${d.path}|${d.owner ?? ""}.${d.name}`] === 1);
  const picks = pool.map((d) => [rnd(), d]).sort((a, b) => a[0] - b[0]).slice(0, N).map((x) => x[1]);
  let hit = 0, exact = 0, body = 0, topOk = 0, topN = 0, lat = [], overBudget = 0, others = 0;
  for (const d of picks) {
    const file = path.join(root, d.path); const orig = fs.readFileSync(file, "utf8"); const lines = orig.split("\n");
    const L = d.start + 1; // 1-based line number the comment will occupy (first line after the declaration's first line)
    const indent = (lines[L - 1] ?? "").match(/^\s*/)[0];
    lines.splice(L - 1, 0, `${indent}${d.path.endsWith(".py") ? "#" : "//"} tome-edit`);
    fs.writeFileSync(file, lines.join("\n"));
    const t = performance.now();
    const res = T.materializeDiff(root, { maxTokens: 1200 });
    lat.push(performance.now() - t);
    const want = d.owner ? `${d.owner}.${d.name}` : d.name;
    if ("error" in res) r.check(false, "materializeDiff errored", res.error);
    else {
      const f = res.files.find((x) => x.path === d.path);
      const names = (f?.touched ?? []).map((x) => x.name);
      const inside = (f?.touched ?? []).some((x) => x.name === want || (x.start >= d.start && x.end <= d.end + 1)); // the symbol, or a helper nested in it
      if (inside) hit++; else r.check(false, "edit not attributed to its symbol", `${d.path} ${want} → [${names.join(", ")}]`);
      if (names.length === 1 && inside) exact++;
      if (res.files.length === 1) { /* only the edited file */ } else others++;
      if (res.context.includes(`### ${d.path}:`)) body++;
      if (T.estimateTokens(res.context) > 1200) overBudget++;
    }
    // top-of-file edit: nothing but "top level" must change
    if (picks.indexOf(d) % 4 === 0) {
      fs.writeFileSync(file, `${d.path.endsWith(".py") ? "#" : "//"} tome-top\n` + orig); topN++;
      const t2 = T.materializeDiff(root, { maxTokens: 1200 });
      const ff = "error" in t2 ? null : t2.files.find((x) => x.path === d.path);
      if (ff && ff.touched.length === 0 && ff.topLevel === 1) topOk++; else r.check(false, "top-of-file edit touched a symbol", `${d.path}: ${JSON.stringify(ff?.touched.map((x) => x.name))} top=${ff?.topLevel}`);
    }
    fs.writeFileSync(file, orig);
  }
  const label = path.basename(src);
  console.log(`  ${label.padEnd(8)} edits ${picks.length}: symbol found ${pct(hit, picks.length)}, exactly one symbol ${pct(exact, picks.length)}, body delivered ${pct(body, picks.length)}, top-level ${pct(topOk, topN)}, p50/p95 ${[...lat].sort((a, b) => a - b)[Math.floor(lat.length / 2)].toFixed(0)}/${p95(lat).toFixed(0)}ms, other files reported ${others}`);
  r.check(hit / picks.length >= 0.99, `${label}: symbol attribution below 99%`, pct(hit, picks.length));
  r.check(exact / picks.length >= 0.97, `${label}: edits attributed to more than one symbol`, pct(exact, picks.length));
  r.check(body / picks.length >= 0.95, `${label}: changed body not delivered`, pct(body, picks.length));
  r.check(topOk === topN, `${label}: top-of-file edits misattributed`, `${topOk}/${topN}`);
  r.check(overBudget === 0 && others === 0, `${label}: budget overrun or unrelated files reported`, `${overBudget}/${others}`);
  r.check(p95(lat) < timeLimit(1500), `${label}: diff too slow`, `${p95(lat).toFixed(0)}ms`);
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(r.done() ? 1 : 0);
