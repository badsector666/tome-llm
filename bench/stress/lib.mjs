/** Shared helpers for the stress rounds. Each round states an invariant and reports every violation. */
import fs from "fs";
import os from "os";
import path from "path";
import { createHash } from "crypto";
import { fileURLToPath, pathToFileURL } from "url";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const QUICK = process.env.TOME_STRESS_QUICK === "1";
export const JOBS = Math.max(1, Number(process.env.TOME_STRESS_JOBS ?? 1));
/** Timing checks scale with concurrent rounds so CPU contention does not look like a regression. */
export const timeLimit = (ms) => Math.round(ms * JOBS);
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

const DIRS = ["src", "test", "bench", "docs", "scripts"];
const FILES = ["package.json", "README.md"];
const IGNORE = /(^|[\\/])(work|results|\.tome)([\\/]|$)/;

/** Fingerprint the source tree so every round process reuses one filtered template instead of re-walking the repo. */
function stamp() {
  const h = createHash("sha1");
  const walk = (p) => {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      if (IGNORE.test(e.name)) continue;
      const q = path.join(p, e.name);
      if (e.isDirectory()) walk(q);
      else if (e.isFile()) h.update(q.slice(REPO.length) + ":" + fs.statSync(q).mtimeMs + ";");
    }
  };
  for (const d of DIRS) walk(path.join(REPO, d));
  for (const f of FILES) h.update(f + ":" + fs.statSync(path.join(REPO, f)).mtimeMs + ";");
  return h.digest("hex").slice(0, 12);
}

function template() {
  const t = path.join(os.tmpdir(), "tome-self-template-" + stamp());
  if (!fs.existsSync(t)) {
    const staging = t + "-" + process.pid;
    fs.rmSync(staging, { recursive: true, force: true });
    fs.mkdirSync(staging, { recursive: true });
    for (const d of DIRS) fs.cpSync(path.join(REPO, d), path.join(staging, d), { recursive: true, filter: (s) => !IGNORE.test(s) });
    for (const f of FILES) fs.copyFileSync(path.join(REPO, f), path.join(staging, f));
    try { fs.renameSync(staging, t); } catch { fs.rmSync(staging, { recursive: true, force: true }); }
  }
  return t;
}

/** Copy of this repo's own tree (src, test, bench, docs) so a round can index "Tome on itself" without writing into it. */
export function selfCopy() {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "tome-self-"));
  fs.cpSync(template(), dest, { recursive: true });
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
