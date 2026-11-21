/**
 * Round 12 — walk throughput A/B on a synthetic PHP/Go corpus.
 *   bun bench/stress/round12-walk-throughput.mjs [files] [rounds]
 * Compares the legacy path.relative()-per-entry walk with the current prefix-based
 * walk, and verifies both produce byte-identical entries.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const load = (p) => import(pathToFileURL(path.join(REPO, p)).href);
const n = Number(process.argv[2] || 2000);
const rounds = Number(process.argv[3] || 5);
const root = fs.mkdtempSync(path.join(os.tmpdir(), `tome-walk-${n}-`));

for (let i = 0; i < n; i++) {
  const dir = path.join(root, "src", `pkg${i % 20}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `svc${i}.${i % 2 ? "php" : "go"}`), `<?php // ${i}\nclass S${i} {}\n`);
}

const { walk } = await load("src/snapshot/walk.ts");
const { CODE_EXTENSIONS } = await load("src/extract/lang.ts");
const IGNORE = new Set(["node_modules", ".git", ".tome", "dist", "build", "coverage", ".next", ".nuxt", ".cache", "vendor", "__pycache__", ".venv", "target", "bin", "obj", "venv", "site-packages"]);
const CODE_EXT = new Set([...CODE_EXTENSIONS, ".json", ".md", ".css", ".html", ".vue", ".svelte"]);

/** The pre-optimization implementation, kept here as the A/B baseline. */
function legacyWalk(root, maxDepth = 64) {
  const out = [];
  const rec = (dir, depth) => {
    if (depth > maxDepth) return;
    let entries;
    try { entries = fs.readdirSync(dir); } catch { return; }
    for (const name of entries) {
      if (IGNORE.has(name) || name.startsWith(".")) continue;
      const abs = path.join(dir, name);
      let st;
      try { st = fs.lstatSync(abs); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      const rel = path.sep === "\\" ? path.relative(root, abs).replace(/\\/g, "/") : path.relative(root, abs);
      if (st.isDirectory()) {
        out.push({ abs, rel, size: 0, mtime: st.mtimeMs, ctime: st.ctimeMs, isDir: true });
        rec(abs, depth + 1);
      } else if (st.isFile() && CODE_EXT.has(path.extname(name).toLowerCase())) {
        out.push({ abs, rel, size: st.size, mtime: st.mtimeMs, ctime: st.ctimeMs, isDir: false });
      }
    }
  };
  rec(root, 0);
  return out;
}

const expected = legacyWalk(root);
const actual = walk(root);
const same = JSON.stringify(expected) === JSON.stringify(actual);
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const time = (f) => { const t = performance.now(); f(); return performance.now() - t; };

legacyWalk(root); walk(root); // warm up
const legacy = [], current = [];
for (let i = 0; i < rounds; i++) { legacy.push(time(() => legacyWalk(root))); current.push(time(() => walk(root))); }
const before = median(legacy), after = median(current);

console.log(`files=${n} entries=${actual.length} rounds=${rounds}`);
console.log(`legacy  median ${before.toFixed(1).padStart(8)} ms  ${(before / n).toFixed(3)} ms/file`);
console.log(`current median ${after.toFixed(1).padStart(8)} ms  ${(after / n).toFixed(3)} ms/file`);
console.log(`speedup ${(before / after).toFixed(2)}x   output identical: ${same}`);
fs.rmSync(root, { recursive: true, force: true });
process.exit(same && after < before ? 0 : 1);
