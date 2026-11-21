/** Round 10 — Python on real code: the extractor vs Python's own `ast` over the stdlib and site-packages found on this machine. */
import fs from "fs"; import path from "path";
import { execFileSync } from "child_process";
import { REPO, Report } from "./lib.mjs";
import { pythonDeclarations } from "../oracle/oracle.mjs";
const { extractPySymbols } = await import(path.join(REPO, "src/extract/py-symbols.ts"));
const { extractPyImports } = await import(path.join(REPO, "src/extract/py-imports.ts"));
const r = new Report("round 10: python real-world differential");
const N = Number(process.argv[2] || 1500);
const roots = (process.argv[3] || execFileSync("python3", ["-c", "import sysconfig,site;print(','.join([sysconfig.get_paths()['stdlib'], sysconfig.get_paths()['purelib']]))"], { encoding: "utf8" }).trim()).split(",").filter((d) => fs.existsSync(d));
const files = execFileSync("find", [...roots, "-name", "*.py", "-size", "-400k", "-size", "+0", "-not", "-path", "*/test/*", "-not", "-path", "*/tests/*"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean);
let seed = 77; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const sample = files.map((f) => [rnd(), f]).sort((a, b) => a[0] - b[0]).slice(0, N).map((x) => x[1]);
const oracle = pythonDeclarations(sample.map((f) => [f, f]));
const kinds = {}, miss = {}, ex = {}, slow = []; let collisions = 0, total = 0, found = 0, startOk = 0, endOk = 0, extras = 0, crashed = 0, importSpecs = 0, graded = 0;
for (const file of sample) {
  const decls = oracle.get(file); if (!decls) continue; graded++;
  const text = fs.readFileSync(file, "utf8"); const lines = text.split("\n");
  let syms; const t = performance.now();
  try { syms = extractPySymbols(file, text); importSpecs += extractPyImports(text).length; } catch (e) { crashed++; r.check(false, "python extractor crashed on a real file", `${file}: ${e.message}`); continue; }
  const ms = performance.now() - t; if (ms > 1500) slow.push([file, Math.round(ms)]);
  const by = new Map(syms.map((s) => [s.name, s])); const used = new Set();
  const keyOf = (d) => (d.owner ? `${d.owner}.${d.name}` : d.name); const dupCount = new Map(); for (const d of decls) dupCount.set(keyOf(d), (dupCount.get(keyOf(d)) || 0) + 1);
  for (const d of decls) {
    kinds[d.kind] ??= [0, 0]; kinds[d.kind][1]++; total++;
    const key = d.owner ? `${d.owner}.${d.name}` : d.name;
    if (!by.has(key) || used.has(key)) { if (dupCount.get(key) > 1) { collisions++; continue; } /* same name defined again in the file: one symbol per name by design */ const src = (lines[d.start - 1] || "").trim(); const shape = d.kind + " " + src.replace(/[\w$]+/g, "w").slice(0, 24); miss[shape] = (miss[shape] || 0) + 1; ex[shape] ??= `${path.basename(file)}:${d.start} ${src.slice(0, 70)}`; continue; }
    used.add(key); kinds[d.kind][0]++; found++;
    const s = by.get(key); if (s.start === d.start) startOk++; if (s.end === d.end) endOk++;
  }
  extras += syms.filter((s) => !used.has(s.name)).length;
}
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : "-") + "%";
console.log(`  ${graded}/${sample.length} parseable real files, ${total} AST declarations, ${importSpecs} import specs extracted`);
console.log(`  same-name redefinitions (one symbol per name, by design): ${collisions}; recall excluding them: ${pct(found, total - collisions)}`);
console.log("  recall:", pct(found, total), " by kind:", Object.entries(kinds).map(([k, [f, t]]) => `${k} ${pct(f, t)} (${t})`).join("  "));
console.log("  start exact:", pct(startOk, found), " end exact:", pct(endOk, found), " extra symbols:", extras, " crashes:", crashed);
console.log("  GENUINE misses (name is unique in its file):"); for (const [k, v] of Object.entries(miss).sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`    ${String(v).padStart(3)}× ${ex[k]}`);
console.log("  slowest:", slow.slice(0, 3).map(([f, ms]) => `${ms}ms ${path.basename(f)}`).join(", ") || "none over 1.5s");
r.check(found / (total - collisions) >= 0.99, "python recall (excluding redefinitions) below 99%", pct(found, total - collisions));
r.check(endOk / found >= 0.97, "python end-line accuracy below 97%", pct(endOk, found));
r.check(slow.length === 0, "python files slower than 1.5s", `${slow.length}`);
process.exit(r.done() ? 1 : 0);
