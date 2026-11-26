/**
 * Round 3 — scale pressure. Synthetic repos with a realistic vocabulary; measures where time and memory go.
 *   node bench/stress/round3-scale.mjs [files...]    (default 1000 5000 20000)
 * Invariants (per size): focus p50 ≤ 1000ms (TOME_STRESS_FOCUS_MS) and p95 ≤ 1500ms, no-change update ≤ ½ of cold init, RSS ≤ 2GB.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { load, Report, REPO, timeLimit } from "./lib.mjs";

const T = await load();
const sizes = process.argv.slice(2).map(Number).filter(Boolean);
const SIZES = sizes.length ? sizes : [1000, 5000, 20000];
const VERBS = ["get", "set", "parse", "build", "load", "save", "render", "handle", "resolve", "create", "update", "remove", "validate", "format", "compute"];
const NOUNS = ["user", "order", "invoice", "token", "cache", "session", "route", "config", "stream", "buffer", "schema", "query", "event", "queue", "plugin", "report"];
const rnd = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

function makeRepo(n) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `tome-scale-${n}-`));
  const r = rnd(n);
  const pick = (a) => a[Math.floor(r() * a.length)];
  for (let i = 0; i < n; i++) {
    const dir = path.join(root, "src", `pkg${i % 40}`, `mod${i % 13}`);
    fs.mkdirSync(dir, { recursive: true });
    const lines = [`import { shared${i % 7} } from "../../util${i % 5}.ts";`];
    for (let f = 0; f < 10; f++) {
      const name = `${pick(VERBS)}${pick(NOUNS)[0].toUpperCase()}${pick(NOUNS).slice(1)}${i}x${f}`;
      lines.push(`export function ${name}(a: number, b: string) {`, `  return a + b.length;`, `}`);
    }
    lines.push(`export class Service${i} {`, `  run() {`, `    return ${i};`, `  }`, `}`);
    fs.writeFileSync(path.join(dir, `${pick(NOUNS)}-${pick(VERBS)}-${i}.ts`), lines.join("\n") + "\n");
  }
  return root;
}
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const p95 = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)];
const ms = (f) => { const t = performance.now(); const v = f(); return v instanceof Promise ? v.then(() => performance.now() - t) : performance.now() - t; };

const r = new Report("round 3: scale");
const QUERIES = ["parse user", "how does the order cache work", "handleSessionToken", "update", "validate schema query", "render report", "service run", "the of", "zzzz nomatch", "get invoice 17x3"];
console.log("files    syms   init    update(0)  update(1%)  snapshot  focus p50/p95  slice  cascade   rss   cold-CLI focus/cascade");
const cli = (root, ...a) => { const t = performance.now(); const p = spawnSync(process.execPath, [path.join(REPO, "src/cli/main.ts"), ...a], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }); return [performance.now() - t, p.status]; };
for (const n of SIZES) {
  const root = makeRepo(n);
  const init = await ms(() => T.init({ root, force: true }));
  const snap = T.loadSnapshot(root);
  const bytes = fs.statSync(path.join(root, ".tome", "snapshot.json")).size;
  const up0 = await ms(() => T.update({ root }));
  // touch 1% of files
  const files = Object.keys(snap.tree).filter((k) => snap.tree[k].kind === "file");
  for (let i = 0; i < Math.max(1, Math.floor(n / 100)); i++) fs.appendFileSync(path.join(root, files[i * 97 % files.length]), `export const touched${i} = ${i};\n`);
  const up1 = await ms(() => T.update({ root }));
  const lat = [];
  for (let k = 0; k < 3; k++) for (const q of QUERIES) { fs.rmSync(path.join(root, ".tome", "history.json"), { force: true }); lat.push(await ms(() => T.materialize(root, { query: q, maxTokens: 800, record: false }))); }
  const sliceT = await ms(() => T.sliceSymbol(root, `${files[0]}:Service0`, 200));
  const casc = await ms(() => T.runCampaign(root, T.defaultCascade("parse user token", 800)));
  const rss = process.memoryUsage().rss / 1048576;
  const [coldFocus, st1] = cli(root, "focus", "parse user token", "--budget", "800");
  const [coldCasc, st2] = cli(root, "cascade", "parse user token", "--budget", "800");
  console.log(`${String(n).padStart(5)} ${String(snap.stats.symbols).padStart(7)} ${(init / 1000).toFixed(1).padStart(5)}s  ${(up0 / 1000).toFixed(1).padStart(6)}s   ${(up1 / 1000).toFixed(1).padStart(6)}s   ${(bytes / 1048576).toFixed(1).padStart(5)}MB  ${median(lat).toFixed(0).padStart(5)}/${p95(lat).toFixed(0).padStart(5)}ms  ${sliceT.toFixed(0).padStart(4)}ms ${casc.toFixed(0).padStart(6)}ms ${rss.toFixed(0).padStart(5)}MB   ${(coldFocus / 1000).toFixed(1)}s / ${(coldCasc / 1000).toFixed(1)}s`);
  r.check(st1 === 0 && st2 === 0, `${n} files: CLI exit status`, `${st1}/${st2}`);
  r.check(coldFocus <= timeLimit(6000), `${n} files: cold CLI focus too slow`, `${coldFocus.toFixed(0)}ms`);
  r.check(coldCasc <= timeLimit(8000), `${n} files: cold CLI cascade too slow`, `${coldCasc.toFixed(0)}ms`);
  r.check(median(lat) <= timeLimit(Number(process.env.TOME_STRESS_FOCUS_MS ?? 1000)), `${n} files: focus p50 too slow`, `${median(lat).toFixed(0)}ms`);
  r.check(p95(lat) <= timeLimit(1500), `${n} files: focus p95 too slow`, `${p95(lat).toFixed(0)}ms`);
  r.check(up0 <= init / 2, `${n} files: no-change update not cheaper than init`, `${up0.toFixed(0)}ms vs ${init.toFixed(0)}ms`);
  r.check(rss <= 2048, `${n} files: memory`, `${rss.toFixed(0)}MB`);
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(r.done() ? 1 : 0);
