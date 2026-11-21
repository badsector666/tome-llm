/** Ground-truth differential for Tome's language extractors: `bun bench/oracle/lang/run.mjs <lang> [N]`.
 *  Oracle = an independent parser for that language (see ORACLES; setup in bench/oracle/README.md); tool = Tome's registry exactly as a snapshot build calls it. */
import fs from "fs"; import path from "path";
import { execFileSync, spawnSync } from "child_process";
import { fileURLToPath, pathToFileURL } from "url";
const HERE = path.dirname(fileURLToPath(import.meta.url)); const REPO = path.resolve(HERE, "../../..");
const SRC = (p) => import(pathToFileURL(path.join(REPO, "src/extract", p)).href);
const { extractSymbolsFor } = await SRC("lang.ts");

const first = (...ds) => ds.find((d) => fs.existsSync(d)) || ds[0];
export const ORACLES = {
  go: { exts: [".go"], roots: () => [process.env.GO_CORPUS || first("/usr/lib/go/src")], skip: /(_test\.go$|\/testdata\/|\/vendor\/|\/cmd\/)/, cmd: () => { const bin = process.env.GO_ORACLE || "/tmp/go-oracle"; if (!fs.existsSync(bin)) execFileSync("go", ["build", "-o", bin, path.join(HERE, "go-oracle.go")]); return [bin]; } },
  ruby: { exts: [".rb"], roots: () => [process.env.RUBY_CORPUS || "/usr/lib/ruby"], skip: /(\/test\/|\/spec\/|\/rbs\/|\/bundled_gems\/)/, cmd: () => ["ruby", path.join(HERE, "ruby-oracle.rb")] },
  php: { exts: [".php"], roots: () => (process.env.PHP_CORPUS ? process.env.PHP_CORPUS.split(",") : ["/tmp/php/symfony-heads-7.1/src", "/tmp/php/monolog-heads-main/src"]), skip: /(\/tests?\/)/, cmd: () => ["php", path.join(HERE, "php-oracle.php")] },
  rust: { exts: [".rs"], roots: () => [process.env.RUST_CORPUS || "/usr/lib/rustlib/src/rust/library"], skip: /(\/tests?\/|\/benches\/)/, cmd: () => [process.env.RUST_ORACLE || "/tmp/rust-oracle"] },
  c: { exts: [".c", ".h"], roots: () => (process.env.C_CORPUS ? process.env.C_CORPUS.split(",") : ["/tmp/cc/redis-heads-unstable/src"]), skip: /(\/test|\/deps\/)/, cmd: () => ["python3", path.join(HERE, "c-oracle.py")] },
  cpp: { exts: [".cc", ".cpp", ".h", ".hpp"], roots: () => (process.env.CPP_CORPUS ? process.env.CPP_CORPUS.split(",") : ["/tmp/cc/leveldb-heads-main"]), skip: /(_test\.|\/third_party\/|\/benchmarks?\/)/, cmd: () => ["python3", path.join(HERE, "c-oracle.py")] },
  csharp: { exts: [".cs"], roots: () => (process.env.CS_CORPUS ? process.env.CS_CORPUS.split(",") : ["/tmp/corp/Newtonsoft.Json-master/Src"]), skip: /(\/Tests?\/|Newtonsoft\.Json\.Tests)/, cmd: () => ["python3", path.join(HERE, "ts-oracle.py"), "csharp"] },
  kotlin: { exts: [".kt"], roots: () => (process.env.KT_CORPUS ? process.env.KT_CORPUS.split(",") : ["/tmp/corp/koin-main", "/tmp/corp/kotlinx-datetime-master"]), skip: /(\/test|Test\.kt)/, cmd: () => ["python3", path.join(HERE, "ts-oracle.py"), "kotlin"] },
  swift: { exts: [".swift"], roots: () => (process.env.SWIFT_CORPUS ? process.env.SWIFT_CORPUS.split(",") : ["/tmp/corp/Alamofire-master/Source"]), skip: /(Tests?\/)/, cmd: () => ["python3", path.join(HERE, "ts-oracle.py"), "swift"] },
  java: { exts: [".java"], roots: () => [process.env.JAVA_CORPUS || "/tmp/java-src"], skip: /(\/test\/)/, cmd: () => ["java", "-cp", process.env.JAVA_ORACLE_DIR || "/tmp/java-oracle", "JavaOracle"] },
  scala: { exts: [".scala"], roots: () => [process.env.SCALA_CORPUS || "/tmp/tome-corpus/scala-cats-effect"], skip: /(\/test|\/tests?\/)/, cmd: () => ["python3", path.join(HERE, "tree-oracle.py"), "scala"] },
  dart: { exts: [".dart"], roots: () => [process.env.DART_CORPUS || "/tmp/tome-corpus/dart-http"], skip: /(\/test\/)/, cmd: () => ["python3", path.join(HERE, "tree-oracle.py"), "dart"] },
  lua: { exts: [".lua"], roots: () => [process.env.LUA_CORPUS || "/tmp/tome-corpus/lua-plenary"], skip: /(\/test\/)/, cmd: () => ["python3", path.join(HERE, "tree-oracle.py"), "lua"] },
  shell: { exts: [".sh"], roots: () => [process.env.SHELL_CORPUS || "/tmp/tome-corpus/shell-ohmyzsh"], skip: /(\/test\/)/, cmd: () => ["python3", path.join(HERE, "tree-oracle.py"), "shell"] },
  zig: { exts: [".zig"], roots: () => [process.env.ZIG_CORPUS || "/tmp/tome-corpus/zig-std"], skip: /(\/test\/)/, cmd: () => ["python3", path.join(HERE, "tree-oracle.py"), "zig"] },
  elixir: { exts: [".ex"], roots: () => [process.env.ELIXIR_CORPUS || "/tmp/tome-corpus/elixir/lib"], skip: /(\/test\/)/, cmd: () => ["python3", path.join(HERE, "tree-oracle.py"), "elixir"] },
  haskell: { exts: [".hs"], roots: () => [process.env.HASKELL_CORPUS || "/tmp/tome-corpus/haskell-containers"], skip: /(\/test\/)/, cmd: () => ["python3", path.join(HERE, "tree-oracle.py"), "haskell"] },
};
const lang = process.argv[2]; const o = ORACLES[lang]; if (!o) { console.error("languages:", Object.keys(ORACLES).join(", ")); process.exit(2); }
const N = Number(process.argv[3] && /^\d+$/.test(process.argv[3]) ? process.argv[3] : 1500); const diag = process.argv.includes("--diag");
const files = o.roots().filter((d) => fs.existsSync(d)).flatMap((r) => execFileSync("find", ["-L", r, "-type", "f", ...o.exts.flatMap((e, i) => (i ? ["-o"] : []).concat(["-name", "*" + e])), "-size", "-400k", "-size", "+0"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n")).filter((f) => f && !o.skip.test(f));
let seed = 77; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const sample = files.map((f) => [rnd(), f]).sort((a, b) => a[0] - b[0]).slice(0, N).map((x) => x[1]);
const [cmd, ...args] = o.cmd();
const run = spawnSync(cmd, args, { input: JSON.stringify(sample.map((f) => [f, f])), encoding: "utf8", maxBuffer: 1 << 29, env: { ...process.env, ...(lang === "cpp" ? { ORACLE_CPP: "1" } : {}) } });
if (run.status !== 0) { console.error("oracle failed:", run.stderr.slice(0, 500)); process.exit(1); }
const truth = JSON.parse(run.stdout); const graded = sample.filter((f) => truth[f]);

const t0 = performance.now();
const got = new Map(); for (const f of graded) got.set(f, extractSymbolsFor(f, fs.readFileSync(f, "utf8")));
const ms = performance.now() - t0;

const key = (d) => (d.owner ? `${d.owner}.${d.name}` : d.name); const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : "-") + "%";
let tolStart = 0, uniq = 0; const endBad = {}, endEx = {}, startBad = {}, startEx = {}; let total = 0, coll = 0, found = 0, sOk = 0, eOk = 0, extra = 0, tolFound = 0; const kinds = {}, miss = {}, mex = {}, xex = [];
for (const f of graded) {
  const decls = truth[f], by = new Map(got.get(f).map((s) => [s.name, s])), dup = new Map(), used = new Set(); const lines = fs.readFileSync(f, "utf8").split("\n");
  for (const d of decls) dup.set(key(d), (dup.get(key(d)) || 0) + 1);
  const tolerant = (k) => { for (const n of by.keys()) if (n !== k && (k.endsWith("." + n) || n.endsWith("." + k)) && !used.has("~" + n)) return n; return null; }; // compound module paths may be reported by their last segments, or kept fully qualified
  for (const d of decls) {
    const k = key(d); total++; kinds[d.kind] ??= [0, 0]; kinds[d.kind][1]++;
    if ((!by.has(k) || used.has(k)) && dup.get(k) === 1) { const n = tolerant(k); if (n) { used.add("~" + n); tolFound++; const s = by.get(n); if (s.start === d.start) tolStart++; } }
    if (!by.has(k) || used.has(k)) { if (dup.get(k) > 1) coll++; else { const src = (lines[d.start - 1] || "").trim(); const shape = d.kind + " " + src.replace(/[\w$]+/g, "w").slice(0, 22); miss[shape] = (miss[shape] || 0) + 1; mex[shape] ??= `${path.basename(f)}:${d.start} [${k}] ${src.slice(0, 60)}`; } continue; }
    used.add(k); found++; kinds[d.kind][0]++; const s = by.get(k); if (dup.get(k) === 1) { uniq++; if (s.start === d.start) sOk++; else { startBad[d.kind] = (startBad[d.kind] || 0) + 1; startEx[d.kind] ??= `${path.basename(f)} ${k} oracle ${d.start} got ${s.start}`; } if (s.end === d.end) eOk++; else { endBad[d.kind] = (endBad[d.kind] || 0) + 1; endEx[d.kind] ??= `${path.basename(f)} ${k} oracle ${d.start}-${d.end} got ${s.start}-${s.end}`; } }
  }
  const names = new Set(decls.map(key)); for (const s of got.get(f)) if (!names.has(s.name)) { extra++; if (xex.length < 14) xex.push(`${s.kind} ${s.name} ${path.basename(f)}:${s.start}`); }
}
console.log(`${lang}: ${graded.length}/${sample.length} parseable files, ${total} declarations (ground truth: ${cmd})`);
console.log(`  recall ${pct(found, total)} (excl. same-name redefinitions ${pct(found, total - coll)}; ${coll} redefinitions) | start exact ${pct(sOk, uniq)} | end exact ${pct(eOk, uniq)} (unique names) | extra symbols ${extra} | ${ms.toFixed(0)} ms for the batch`);
if (tolFound) console.log(`  qualifier-tolerant (compound A::B paths matched by suffix): +${tolFound} found, ${pct(found + tolFound, total - coll)} recall excl. redefinitions, ${pct(tolStart, tolFound)} of those with exact start`);
if (Object.keys(startBad).length) console.log("  start mismatches:", Object.entries(startBad).map(([k, v]) => `${k} ${v} (e.g. ${startEx[k]})`).join(" | "));
if (Object.keys(endBad).length) console.log("  end mismatches:", Object.entries(endBad).map(([k, v]) => `${k} ${v} (e.g. ${endEx[k]})`).join(" | "));
console.log(`  by kind: ${Object.entries(kinds).map(([k, [a, b]]) => `${k} ${pct(a, b)} (${b})`).join("  ")}`);
if (diag || true) { console.log("  top misses (unique names):"); for (const [k, v] of Object.entries(miss).sort((a, b) => b[1] - a[1]).slice(0, 6)) console.log(`    ${String(v).padStart(4)}× ${mex[k]}`); if (xex.length) console.log("  extras e.g.:", xex.join(" | ")); }
