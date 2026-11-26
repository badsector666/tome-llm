/** Round 8 — differential test on real code: the extractor vs the TypeScript AST over thousands of files found on disk. */
import fs from "fs"; import path from "path";
import { execFileSync } from "child_process";
import { REPO, Report } from "./lib.mjs";
import { declarationsOfSource } from "../oracle/oracle.mjs";
const { extractSymbols } = await import(path.join(REPO, "src/extract/symbols.ts"));
const r = new Report("round 8: real-world differential");
const N = Number(process.argv[2] || 3000);
const globalRoot = (() => { try { return execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(); } catch { return ""; } })();
const roots = (process.argv[3] || [globalRoot, "/usr/lib/node_modules"].filter(Boolean).join(",")).split(",").filter((d) => fs.existsSync(d)); // any real JS/TS on this machine
const files = execFileSync("find", [...roots, "-type", "f", "(", "-name", "*.js", "-o", "-name", "*.mjs", "-o", "-name", "*.cjs", "-o", "-name", "*.ts", "-o", "-name", "*.tsx", ")", "-not", "-name", "*.d.ts", "-not", "-name", "*.min.js", "-size", "-400k", "-size", "+0"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean);
let seed = 99; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const sample = files.map((f) => [rnd(), f]).sort((a, b) => a[0] - b[0]).slice(0, N).map((x) => x[1]);
const kinds = {}, miss = {}, slow = [], ex = {}; const mini = { files: 0, total: 0, found: 0 }; let total = 0, found = 0, endOk = 0, startOk = 0, bogus = 0, crashed = 0, nested = 0, collisions = 0;
for (const file of sample) {
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split("\n"); const isMin = text.length / lines.length > 160 || lines.some((l) => l.length > 3000); // bundled / minified: many declarations per line
  let oracle; try { oracle = declarationsOfSource(file, text); } catch { continue; }
  const t = performance.now(); let syms;
  try { syms = extractSymbols(file, text); } catch (e) { crashed++; r.check(false, "extractor crashed on a real file", `${file}: ${e.message}`); continue; }
  const ms = performance.now() - t; if (ms > 1500) slow.push([file, Math.round(ms)]);
  const byName = new Map(syms.map((s) => [s.name, s])); const used = new Set();
  const nameOf = (d) => d.owner ? `${d.owner}.${d.name}` : d.name;
  const dup = new Map(); for (const d of oracle) dup.set(nameOf(d), (dup.get(nameOf(d)) ?? 0) + 1);
  for (const d of oracle) {
    if ((dup.get(nameOf(d)) ?? 0) > 1) { collisions++; continue; } // one symbol per name by design
    if (isMin) { mini.total++; } else { kinds[d.kind] ??= [0, 0]; kinds[d.kind][1]++; total++; }
    const key = [d.owner ? `${d.owner}.${d.name}` : null, d.name].filter(Boolean).find((k) => byName.has(k) && !used.has(k));
    if (!key) { if (!isMin) { const src = lines[d.start - 1].trim(); const shape = d.kind + " " + src.replace(/[\w$]+/g, "w").slice(0, 26); miss[shape] = (miss[shape] || 0) + 1; ex[shape] ??= `${path.basename(file)}:${d.start} ${src.slice(0, 70)}`; } continue; }
    used.add(key); if (isMin) { mini.found++; continue; }
    kinds[d.kind][0]++; found++;
    const s = byName.get(key); if (s.start === d.start) startOk++; if (s.end === d.end) endOk++;
  }
  if (isMin) mini.files++;
  nested += syms.filter((s) => !used.has(s.name)).length;
}
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : "-") + "%";
console.log(`  ${sample.length} real files: ${sample.length - mini.files} source-like (${total} declarations) + ${mini.files} minified/bundled (${mini.total} declarations, recall ${pct(mini.found, mini.total)}, not graded)`);
console.log("  recall:", pct(found, total), " by kind:", Object.entries(kinds).map(([k, [f, t]]) => `${k} ${pct(f, t)} (${t})`).join("  "));
console.log("  start-line exact:", pct(startOk, found), " end-line exact:", pct(endOk, found), " extra symbols (nested/other):", nested, " collisions (one per name):", collisions, " crashes:", crashed);
console.log("  most common MISSED shapes in source files:"); for (const [k, v] of Object.entries(miss).sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`    ${String(v).padStart(3)}× ${ex[k]}`);
console.log("  slowest:", slow.slice(0, 3).map(([f, ms]) => `${ms}ms ${path.basename(f)}`).join(", ") || "none over 1.5s");
r.check(found / total >= 0.97, "recall below 97% on real SOURCE code", pct(found, total));
r.check(endOk / found >= 0.97, "end-line accuracy below 97% on real code", pct(endOk, found));
r.check(slow.length === 0, "files slower than 1.5s", `${slow.length}`);
process.exit(r.done() ? 1 : 0);
