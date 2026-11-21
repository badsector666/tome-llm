/** Round 9 — consistency: incremental update ≡ fresh init after random edit sequences (including mtime-forging rewrites). */
import fs from "fs"; import os from "os"; import path from "path";
import { execFileSync } from "child_process";
import { load, makeRepo, rm, Report } from "./lib.mjs";
const T = await load(); const r = new Report("round 9: incremental ≡ fresh");
const BATCHES = Number(process.argv[2] || 40);
const root = makeRepo(120); const clone = fs.mkdtempSync(path.join(os.tmpdir(), "tome-clone-"));
let seed = 4242; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); const pick = (a) => a[Math.floor(rnd() * a.length)];
const list = () => { const out = []; (function w(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === ".tome") continue; const p = path.join(d, e.name); e.isDirectory() ? w(p) : out.push(p); } })(root); return out.filter((f) => f.endsWith(".ts")); };
const OPS = {
  "same-size edit": () => { const f = pick(list()); const t = fs.readFileSync(f, "utf8"); fs.writeFileSync(f, t.replace(/return a;/, "return b;")); },
  "same-size edit, mtime forged back": () => { const f = pick(list()); const ref = f + ".ref"; fs.writeFileSync(ref, ""); execFileSync("touch", ["-r", f, ref]); const t = fs.readFileSync(f, "utf8"); fs.writeFileSync(f, t.replace(/(function \w)/, (m) => m.slice(0, -1) + "Z")); execFileSync("touch", ["-r", ref, f]); fs.rmSync(ref); }, // exact (nanosecond) mtime restore, like touch -r / rsync -t / cp -p
  "append function": () => { const f = pick(list()); fs.appendFileSync(f, `export function added${Math.floor(rnd() * 1e6)}() {\n  return 1;\n}\n`); },
  "delete file": () => { const l = list(); if (l.length > 20) fs.rmSync(pick(l)); },
  "create file in new dir": () => { const d = path.join(root, "src", `new${Math.floor(rnd() * 50)}`, "deep"); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `n${Math.floor(rnd() * 1e6)}.ts`), "export function fresh() {\n  return 1;\n}\n"); },
  "rename file": () => { const f = pick(list()); fs.renameSync(f, path.join(path.dirname(f), `renamed${Math.floor(rnd() * 1e6)}.ts`)); },
  "delete directory": () => { const dirs = [...new Set(list().map((f) => path.dirname(f)))].filter((d) => d !== path.join(root, "src")); if (dirs.length > 8) fs.rmSync(pick(dirs), { recursive: true, force: true }); },
  "make binary": () => { const f = pick(list()); fs.writeFileSync(f, Buffer.concat([Buffer.from("export function x() {}\n"), Buffer.alloc(100, 0)])); },
  "touch only": () => { const f = pick(list()); const n = new Date(Date.now() + 5000); fs.utimesSync(f, n, n); },
  "empty a file": () => { fs.writeFileSync(pick(list()), ""); },
  "import change": () => { const f = pick(list()); fs.appendFileSync(f, `import { q } from "../../util${Math.floor(rnd() * 5)}.ts";\n`); },
};
const norm = (s) => JSON.stringify({ hash: s.hash, files: Object.values(s.tree).filter((n) => n.kind === "file").map((n) => [n.path, n.hash, n.size]).sort(), dirs: Object.keys(s.tree).filter((k) => s.tree[k].kind === "dir").sort(), symbols: Object.entries(s.symbols).sort(([a], [b]) => (a < b ? -1 : 1)), imports: Object.entries(s.imports).sort(([a], [b]) => (a < b ? -1 : 1)), stats: s.stats });
await T.init({ root, force: true });
const bad = {};
for (let b = 0; b < BATCHES; b++) {
  const applied = [];
  for (let k = 0, n = 1 + Math.floor(rnd() * 5); k < n; k++) { const name = pick(Object.keys(OPS)); try { OPS[name](); applied.push(name); } catch {} }
  await new Promise((res) => setTimeout(res, 3)); // let mtimes differ across batches
  const inc = (await T.update({ root })).snap;
  rm(clone); fs.mkdirSync(clone); fs.cpSync(root, clone, { recursive: true, filter: (s) => !s.endsWith(".tome") });
  const fresh = await T.init({ root: clone, force: true });
  const same = norm(inc) === norm(fresh);
  r.check(same, `update ≠ fresh init after: ${[...new Set(applied)].join(" + ")}`);
  if (!same) for (const a of new Set(applied)) bad[a] = (bad[a] || 0) + 1;
}
console.log("  batches:", BATCHES, "| divergent batches by involved op:", JSON.stringify(bad));
rm(root); rm(clone);
process.exit(r.done() ? 1 : 0);
