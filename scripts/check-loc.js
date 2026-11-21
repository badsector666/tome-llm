#!/usr/bin/env bun
/** Strict LOC checker. ELOC = non-blank, non-comment lines. */

import { readdirSync, readFileSync, statSync } from "fs";
import { join, extname } from "path";

const MAX_PER_FILE = 100;
const root = process.argv[2] || "src";

function eloc(content) {
  return content
    .split("\n")
    .filter((l) => {
      const t = l.trim();
      return t && !t.startsWith("//") && !t.startsWith("/*") && !t.startsWith("*");
    }).length;
}

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, files);
    else if ([".ts", ".js"].includes(extname(name))) files.push(p);
  }
  return files;
}

const files = walk(root);
let fail = 0;
console.log("Tome LOC check (max", MAX_PER_FILE, "ELOC per file)\n");
for (const f of files) {
  const n = eloc(readFileSync(f, "utf8"));
  const status = n > MAX_PER_FILE ? "FAIL" : "ok";
  if (n > MAX_PER_FILE) fail++;
  console.log(`${status.padEnd(4)} ${String(n).padStart(3)}  ${f}`);
}
console.log(fail ? `\n${fail} file(s) over limit` : "\nAll files under limit");
process.exit(fail ? 1 : 0);
