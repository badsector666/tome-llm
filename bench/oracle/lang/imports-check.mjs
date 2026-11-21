/** Import-edge sanity check on a real tree: `bun bench/oracle/lang/imports-check.mjs <id> <root> [N]`. Builds a file-list snapshot, resolves every import, prints the resolve rate and a spread of resolved/unresolved pairs for review (there is no independent parser for edges, so a human reads the samples). */
import fs from "fs"; import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath, pathToFileURL } from "url";
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const imp = (p) => import(pathToFileURL(path.join(REPO, "src/extract", p)).href);
const { languageOf } = await imp("lang.ts");
const [id, root, nArg] = process.argv.slice(2); const N = Number(nArg || 400);
const all = execFileSync("find", ["-L", root, "-type", "f", "-size", "-400k"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean).map((f) => path.relative(root, f));
const tree = Object.fromEntries(all.map((p) => [p, { kind: "file" }])); const snap = { tree };
const files = all.filter((p) => languageOf(p)?.id === id); let seed = 5; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const sample = files.map((f) => [rnd(), f]).sort((a, b) => a[0] - b[0]).slice(0, N).map((x) => x[1]);
const lang = languageOf(sample[0] ?? "x." + id); let total = 0, resolved = 0, withAny = 0; const ok = [], bad = [];
for (const f of sample) { const specs = lang.extractImports(fs.readFileSync(path.join(root, f), "utf8")); if (specs.length) withAny++; for (const s of specs) { total++; const r = lang.resolveImport(snap, f, s); if (r) { resolved++; ok.push(`${f}  ←  ${s}  =>  ${r}`); } else bad.push(`${f}  ←  ${s}`); } }
const pick = (a, n) => a.filter((_, i) => i % Math.max(1, Math.floor(a.length / n)) === 0).slice(0, n);
console.log(`${id}: ${sample.length} files (${withAny} with imports) | ${total} import specs | resolved in-tree: ${resolved} (${total ? (100 * resolved / total).toFixed(0) : 0}%)`);
console.log("  resolved e.g.:\n    " + pick(ok, 6).join("\n    ")); console.log("  unresolved e.g. (external/stdlib expected):\n    " + pick(bad, 6).join("\n    "));
