/** Round 7 — ranking properties on Tome's own source + the npm tree: determinism, budget monotonicity, word-order stability. */
import fs from "fs"; import os from "os"; import path from "path"; import { execFileSync } from "child_process";
import { load, selfCopy, rm, Report } from "./lib.mjs";
import { declarations } from "../oracle/oracle.mjs";
const T = await load(); const r = new Report("round 7: ranking properties");
const copies = [selfCopy()];
const npm = path.join(os.tmpdir(), "tome-npm-r7");
const NPM_SRC = process.env.TOME_NPM_CORPUS || "/usr/lib/node_modules/npm/lib";
if (fs.existsSync(NPM_SRC)) { rm(npm); fs.cpSync(NPM_SRC, npm, { recursive: true }); copies.push(npm); }
const words = (n) => n.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_$#.]+/g, " ").toLowerCase().trim();
for (const root of copies) {
  await T.init({ root, force: true });
  const ds = declarations(root).filter((d) => words(d.name).length >= 5).slice(0, 80);
  let nondet = 0, nonmono = 0, perm = 0, permTotal = 0, symLoss = 0, symTotal = 0;
  for (const d of ds) {
    const q = words(d.name);
    const run = (query, budget) => T.materialize(root, { query, maxTokens: budget, record: false });
    const a = run(q, 400), b = run(q, 400);
    if (a.context !== b.context || JSON.stringify(a.receipt) !== JSON.stringify(b.receipt)) nondet++;
    // budget monotonicity (symbol level): a signature delivered at budget b is still delivered at 2b
    const sigs = (m) => new Set(m.context.split("\n").filter((l) => /^(function|const|class|type|method) /.test(l)));
    let prev = sigs(run(q, 200));
    for (const bud of [400, 800, 1600]) { const cur = sigs(run(q, bud)); for (const s of prev) { symTotal++; if (!cur.has(s)) symLoss++; } prev = cur; }
    // word order should not matter
    const shuffled = q.split(" ").reverse().join(" ");
    if (shuffled !== q) { permTotal++; if (run(q, 400).receipt.items[0]?.path !== run(shuffled, 400).receipt.items[0]?.path) perm++; }
  }
  const label = root.includes("npm") ? "npm" : "self";
  r.check(nondet === 0, `${label}: same query gave different output`, `${nondet}/${ds.length}`);
  r.check(symLoss / Math.max(1, symTotal) <= 0.02, `${label}: a bigger budget LOST previously delivered signatures`, `${symLoss}/${symTotal} (${(100 * symLoss / Math.max(1, symTotal)).toFixed(1)}%)`);
  r.check(perm / Math.max(1, permTotal) <= 0.05, `${label}: reversing query word order changed the top file`, `${perm}/${permTotal}`);
  console.log(`  ${label}: nondeterministic ${nondet}/${ds.length}  monotonic loss ${symLoss}/${symTotal}  order-sensitive ${perm}/${permTotal}`);
  rm(root);
}
process.exit(r.done() ? 1 : 0);
