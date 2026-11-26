/**
 * Tool × code matrix. Each tool is an API-compatible black box (init / materialize / runCampaign / loadSnapshot);
 * ground truth is the TypeScript AST (oracle.mjs), never the tool's own extractor.
 *
 *   node bench/oracle/matrix.mjs                                   # this repo × this repo
 *   node bench/oracle/matrix.mjs --tools mine=/a,theirs=/b --codes a=/a,b=/b,lib=/some/js/dir --shared a,b
 *   flags: --shared names   sample queries from declarations common to those codes (same questions, comparable cells)
 *          --heldout        different phrasings + raw identifiers + partial names (guards against tuning to the default set)
 *          --seed N  --n N  sampling seed / queries per code (default 42 / 100)   --out file.json
 */
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath, pathToFileURL } from "url";
import { declarations, allDeclNames } from "./oracle.mjs";

const arg = (name, dflt) => { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1] : dflt; };
const parseMap = (s) => Object.fromEntries(s.split(",").map((kv) => kv.split("=")));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const TOOLS = parseMap(arg("tools", `tome=${REPO}`));
const CODES = parseMap(arg("codes", `self=${REPO}`));
const SHARED = (arg("shared", "") || "").split(",").filter(Boolean);
const OUT = arg("out", path.join(REPO, "bench/results", `oracle-${new Date().toISOString().replace(/[:.]/g, "-")}.json`));
const N_QUERIES = parseInt(arg("n", "100"), 10);
const QUICK = process.argv.includes("--quick");
const BUDGETS = QUICK ? [800] : [400, 800];
const SEED = parseInt(arg("seed", "42"), 10);
const HELDOUT = process.argv.includes("--heldout");
const HELD_TEMPLATES = ["can you explain how the {w} logic is organized", "I need to change {w}, which file should I look at", "what calls {w}", "show me the code for {w}", "why does {w} fail"];

// ---- helpers
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const words = (n) => n.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/[_$#]+/g, " ").toLowerCase().trim();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Transparent proxy (NOT a real tokenizer): identifier pieces ~6 chars, digits ~3, punctuation 1, newline 1. */
export function proxyTokens(text) {
  let n = 0;
  for (const m of text.matchAll(/[A-Za-z]+|\d+|[^\sA-Za-z\d]|\n/g)) {
    const s = m[0];
    if (/^[A-Za-z]/.test(s)) n += Math.max(1, Math.ceil(s.length / 6));
    else if (/^\d/.test(s)) n += Math.ceil(s.length / 3);
    else n += 1;
  }
  return n;
}
const TEMPLATES = ["how does {w} work", "where is {w} implemented", "fix a bug in {w}"];

function copyCode(src, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  execFileSync("cp", ["-r", src + "/.", dest]);
  fs.rmSync(path.join(dest, ".tome"), { recursive: true, force: true });
  fs.rmSync(path.join(dest, "node_modules"), { recursive: true, force: true });
}

/** Unique-name declarations → known-item queries. Returns decls usable as ground truth. */
function queryDecls(root) {
  const d = declarations(root);
  const count = {};
  for (const x of d) count[x.name] = (count[x.name] || 0) + 1;
  return d.filter((x) => count[x.name] === 1 && x.name !== "constructor" && words(x.name).length >= 5);
}

function pickCommon(roots, n) {
  const key = (x) => `${x.path}:${x.name}`;
  const [first, ...rest] = roots.map(queryDecls);
  const others = rest.map((d) => new Set(d.map(key)));
  const common = first.filter((x) => others.every((set) => set.has(key(x))));
  const r = rng(SEED);
  return common.map((x) => [r(), x]).sort((p, q) => p[0] - q[0]).slice(0, n).map((p) => p[1]);
}
function pickOwn(root, n) {
  const r = rng(SEED);
  return queryDecls(root).map((x) => [r(), x]).sort((p, q) => p[0] - q[0]).slice(0, n).map((p) => p[1]);
}

function blocksOf(context) {
  const m = new Map(); // path -> [blocks]
  for (const b of context.split("\n\n")) {
    const nl = b.indexOf("\n");
    const first = nl < 0 ? b : b.slice(0, nl);
    if (!first || first.startsWith("tome:") || first.startsWith("##") || first.startsWith("campaign:")) {
      // phase header may glue to its first line: "## id: goal\ntome:... \n" then file blocks follow separately
      continue;
    }
    (m.get(first) || m.set(first, []).get(first)).push(b);
  }
  return m;
}
function judge(context, decl, declText) {
  const blocks = blocksOf(context).get(decl.path) || [];
  const re = new RegExp("(?<![\\w$#])" + esc(decl.name) + "(?![\\w$])"); // \\b fails before "#" (private members)
  // body blocks ("### path:Name") also deliver the symbol
  const pins = [...context.matchAll(/(?:^|\n)(### [^\n]+\n[\s\S]*?)(?=\n\n|$)/g)].map((m) => m[1]).filter((b) => b.startsWith(`### ${decl.path}:`) && re.test(b));
  const norm = (t) => t.split("\n").map((l) => l.trim()).filter(Boolean);
  const want = norm(declText);
  const body = want.length > 0 && want.length <= 40 && pins.some((b) => { const have = new Set(norm(b)); return want.every((l) => have.has(l)); });
  return { delivered: blocks.length > 0 || pins.length > 0, symbol: blocks.some((b) => re.test(b.slice(b.indexOf("\n") + 1))) || pins.length > 0, body, copies: blocks.length };
}

async function runCell(toolName, toolRoot, codeName, codeRoot, queries, oracle) {
  const cell = `${toolName}x${codeName}`;
  const dir = path.join(os.tmpdir(), "cells", cell);
  copyCode(codeRoot, dir);
  const T = await import(pathToFileURL(path.join(toolRoot, "src/index.ts")).href);
  const plan = T.defaultCascade ?? T.defaultHunt;
  const histFile = path.join(dir, ".tome", "history.json");
  const resetHist = () => fs.rmSync(histFile, { force: true });
  const declText = (d) => fs.readFileSync(path.join(dir, d.path), "utf8").split("\n").slice(d.start - 1, d.end).join("\n");

  // ---- perf
  const initMs = [];
  for (let i = 0; i < (QUICK ? 1 : 3); i++) { const t = performance.now(); await T.init({ root: dir, force: true }); initMs.push(performance.now() - t); }
  const upMs = [];
  for (let i = 0; i < (QUICK ? 1 : 3); i++) { const t = performance.now(); await T.update({ root: dir }); upMs.push(performance.now() - t); }
  const snap = T.loadSnapshot(dir);
  const snapBytes = fs.statSync(path.join(dir, ".tome", "snapshot.json")).size;

  // ---- extractor vs AST oracle. A snapshot symbol can credit at most ONE oracle declaration (so key collisions cost recall).
  const used = new Set(), kinds = {}, ext = { found: 0, total: oracle.length, startOk: 0, endOk: 0, collisions: 0 };
  for (const d of oracle) {
    kinds[d.kind] ??= { found: 0, total: 0 };
    kinds[d.kind].total++;
    const cands = [d.owner ? `${d.path}:${d.owner}.${d.name}` : null, `${d.path}:${d.name}`].filter(Boolean);
    const key = cands.find((k) => snap.symbols[k] && !used.has(k));
    if (!key) { if (cands.some((k) => used.has(k))) ext.collisions++; continue; }
    used.add(key);
    const s = snap.symbols[key];
    kinds[d.kind].found++; ext.found++;
    if (s.start === d.start) ext.startOk++;
    if (s.end === d.end) ext.endOk++;
  }
  const anyDepth = allDeclNames(path.join(os.tmpdir(), "cells", "_oracle_" + codeName));
  const extras = Object.keys(snap.symbols).filter((k) => !used.has(k));
  const nested = extras.filter((k) => anyDepth.has(k.slice(0, k.lastIndexOf(":") + 1) + k.slice(k.lastIndexOf(":") + 1).split(".").pop()));
  const bogus = extras.filter((k) => !nested.includes(k));
  const bogusNames = {};
  for (const k of bogus) { const n = k.slice(k.lastIndexOf(":") + 1); bogusNames[n] = (bogusNames[n] || 0) + 1; }

  // ---- retrieval
  const rows = [];
  for (let qi = 0; qi < queries.length; qi++) {
    const d = queries[qi];
    const w = words(d.name);
    const parts = w.split(" ");
    const styles = HELDOUT
      ? { camel: d.name.replace(/^#/, "").replace(/^.*\./, ""), nl: HELD_TEMPLATES[qi % 5].replace("{w}", w), partial: parts.length >= 3 ? parts.slice(0, 2).join(" ") : w }
      : { terse: w, conv: TEMPLATES[qi % 3].replace("{w}", w) };
    for (const [style, q] of Object.entries(styles)) {
      for (const budget of BUDGETS) {
        resetHist();
        const t = performance.now();
        const mat = T.materialize(dir, { query: q, maxTokens: budget, record: false });
        const ms = performance.now() - t;
        const items = mat.receipt.items.map((i) => i.path);
        const rank = items.indexOf(d.path) + 1 || null;
        const j = judge(mat.context, d, declText(d));
        rows.push({ mode: "focus", style, budget, q, target: `${d.path}:${d.name}`, top: items.slice(0, 3), rank, kept: mat.receipt.kept.includes(d.path), symbol: j.symbol,
          used: mat.usedTokens, proxy: proxyTokens(mat.context), files: mat.receipt.kept.length, ms,
          pathLeak: w.split(" ").some((t2) => d.path.toLowerCase().includes(t2)) });
      }
      resetHist();
      const t = performance.now();
      const r = T.runCampaign(dir, plan(q, 800));
      const ms = performance.now() - t;
      const j = judge(r.context, d, declText(d));
      const all = [...blocksOf(r.context).values()];
      const total = all.reduce((n, b) => n + b.length, 0);
      rows.push({ mode: "cascade", style, budget: 800, body: j.body, q, target: `${d.path}:${d.name}`, rank: null, kept: j.delivered, symbol: j.symbol, used: r.usedTokens,
        proxy: proxyTokens(r.context), files: all.length, dupBlocks: total - all.length, ms,
        pathLeak: w.split(" ").some((t2) => d.path.toLowerCase().includes(t2)) });
    }
  }
  return { cell, tool: toolName, code: codeName, files: snap.stats.files, symbols: snap.stats.symbols, oracleDecls: oracle.length,
    perf: { initMs: median(initMs), updateMs: median(upMs), snapBytes, focusMs: mean(rows.filter((r) => r.mode === "focus").map((r) => r.ms)) },
    extractor: { ...ext, kinds, extras: extras.length, nested: nested.length, bogus: bogus.length, extraTop: Object.entries(bogusNames).sort((a, b) => b[1] - a[1]).slice(0, 12) },
    rows };
}

const sets = {};
const out = { tools: TOOLS, codes: CODES, cells: [] };
for (const [codeName, codeRoot] of Object.entries(CODES)) copyCode(codeRoot, path.join(os.tmpdir(), "cells", "_oracle_" + codeName));
for (const codeName of Object.keys(CODES)) {
  const copyRoot = path.join(os.tmpdir(), "cells", "_oracle_" + codeName);
  const oracle = declarations(copyRoot);
  const cellRoot = (c) => path.join(os.tmpdir(), "cells", "_oracle_" + c);
  const queries = SHARED.includes(codeName) ? pickCommon(SHARED.map(cellRoot), N_QUERIES) : pickOwn(copyRoot, N_QUERIES);
  sets[codeName] = { oracle, queries };
}
for (const [toolName, toolRoot] of Object.entries(TOOLS)) {
  for (const codeName of Object.keys(CODES)) {
    const t0 = Date.now();
    const res = await runCell(toolName, toolRoot, codeName, CODES[codeName], sets[codeName].queries, sets[codeName].oracle);
    out.cells.push(res);
    console.error(`done ${res.cell} in ${((Date.now() - t0) / 1000).toFixed(1)}s (${res.rows.length} rows)`);
  }
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));
console.error("wrote", OUT);
