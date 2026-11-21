/** Shared helpers for the stress rounds. Each round states an invariant and reports every violation. */
import fs from "fs";
import os from "os";
import path from "path";
import { pathToFileURL } from "url";

export const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
export const load = (root = REPO) => import(pathToFileURL(path.join(root, "src/index.ts")).href);

export function tmpProject(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tome-stress-"));
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  return root;
}
export const rm = (p) => fs.rmSync(p, { recursive: true, force: true });

/** Copy of this repo's own tree (src, test, bench, docs) so a round can index "Tome on itself" without writing into it. */
export function selfCopy() {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "tome-self-"));
  for (const d of ["src", "test", "bench", "docs", "scripts"]) fs.cpSync(path.join(REPO, d), path.join(dest, d), { recursive: true, filter: (s) => !/\/(work|results|\.tome)(\/|$)/.test(s) });
  for (const f of ["package.json", "README.md"]) fs.copyFileSync(path.join(REPO, f), path.join(dest, f));
  return dest;
}

export class Report {
  constructor(name) { this.name = name; this.violations = []; this.checks = 0; }
  check(ok, what, detail = "") { this.checks++; if (!ok) this.violations.push(`${what}${detail ? " — " + detail : ""}`); }
  done() {
    const v = this.violations;
    console.log(`\n[${this.name}] ${this.checks} checks, ${v.length} violation(s)`);
    const seen = new Map();
    for (const x of v) { const k = x.replace(/\d+/g, "N"); seen.set(k, (seen.get(k) || []).concat(x)); }
    for (const [k, xs] of [...seen].slice(0, 60)) console.log(`  ✗ ${xs.length}× ${xs[0]}`);
    return v.length;
  }
}

/** Synthetic repo with n files (shared by the concurrency and scale rounds). */
export function makeRepo(n) {
  const VERBS = ["get", "set", "parse", "build", "load", "save", "render", "handle", "resolve", "create"];
  const NOUNS = ["user", "order", "invoice", "token", "cache", "session", "route", "config", "stream", "buffer"];
  let seed = n; const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const files = {};
  for (let i = 0; i < n; i++) {
    const fns = Array.from({ length: 8 }, (_, f) => `export function ${pick(VERBS)}${pick(NOUNS)[0].toUpperCase()}${pick(NOUNS).slice(1)}${i}x${f}(a: number) {\n  return a;\n}`);
    files[`src/pkg${i % 20}/mod${i % 7}/${pick(NOUNS)}-${i}.ts`] = `import { z } from "../../util${i % 5}.ts";\n${fns.join("\n")}\n`;
  }
  return tmpProject(files);
}

import { spawn } from "child_process";
/** Run a snippet in a fresh node process (API loaded as `T`); resolves with status/stdout/stderr, honours a kill timer. */
export function node(code, { killAfterMs, args = [] } = {}) {
  const src = `import { pathToFileURL } from "url"; const T = await import(pathToFileURL(${JSON.stringify(REPO + "/src/index.ts")}).href);\n${code}`;
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ["--input-type=module", "-e", src, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    const timer = killAfterMs ? setTimeout(() => p.kill("SIGKILL"), killAfterMs) : null;
    p.on("close", (status, signal) => { if (timer) clearTimeout(timer); resolve({ status, signal, stdout: out, stderr: err }); });
  });
}
