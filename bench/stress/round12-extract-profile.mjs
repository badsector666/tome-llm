/**
 * Round 12 — extract-stage profile on a synthetic PHP/Go corpus.
 *   bun bench/stress/round12-extract-profile.mjs [files]
 * Times each phase of a cold `buildSnapshot` so the hot path is visible.
 * Invariant: parallel extraction must not change snapshot output (see test/perf.test.ts).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const load = (p) => import(pathToFileURL(path.join(REPO, p)).href);
const n = Number(process.argv[2] || 2000);
const root = fs.mkdtempSync(path.join(os.tmpdir(), `tome-extract-${n}-`));

const php = (i) => `<?php
// Service ${i}: handles user requests.
namespace App\\Service${i};

use App\\Contract\\Handler;

final class Service${i} implements Handler {
    public const LIMIT = 100;

    /** Handle one request. */
    public function handle(int $id): string {
        $name = "user-" . $id; // inline comment
        return $name;
    }

    private function helper(array $rows): array {
        return array_map(fn($r) => $r['id'], $rows);
    }
}
`;
const go = (i) => `// Package pkg${i} provides widgets.
package pkg${i}

import (
    "fmt"
    "strings"
)

type Widget${i} struct {
    ID   int
    Name string
}

type Store interface {
    Get(id int) (*Widget${i}, error)
}

const (
    MaxItems = 100
    MinItems = 1
)

// New builds a widget.
func New${i}(name string) *Widget${i} {
    return &Widget${i}{Name: strings.TrimSpace(name)}
}

func (s *Store) Get${i}(id int) (*Widget${i}, error) {
    fmt.Println(id)
    return nil, nil
}
`;

for (let i = 0; i < n; i++) {
  const dir = path.join(root, "src", `pkg${i % 20}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `svc${i}.${i % 2 ? "php" : "go"}`), i % 2 ? php(i) : go(i));
}

const { walk } = await load("src/snapshot/walk.ts");
const { hashFile } = await load("src/snapshot/hash.ts");
const { extractSymbolsFor, extractImportsFor } = await load("src/extract/lang.ts");
const { fileSummary } = await load("src/extract/docs.ts");
const { buildSnapshot } = await load("src/snapshot/build.ts");

const ms = (f) => { const t = performance.now(); const v = f(); return v instanceof Promise ? v.then(() => performance.now() - t) : performance.now() - t; };
const entries = walk(root).filter((e) => !e.isDir);
const contents = entries.map((e) => fs.readFileSync(e.abs, "utf8"));
const syms = entries.map((e, k) => extractSymbolsFor(e.rel, contents[k]));
const t = {};
t.walk = await ms(() => walk(root));
t.read = await ms(() => entries.map((e) => fs.readFileSync(e.abs, "utf8")));
t.hash = await ms(async () => { for (const c of contents) await hashFile(c); });
t.symbols = await ms(() => entries.map((e, k) => extractSymbolsFor(e.rel, contents[k])));
t.imports = await ms(() => entries.map((e, k) => extractImportsFor(e.rel, contents[k])));
t.docs = await ms(() => entries.map((e, k) => fileSummary(e.rel, contents[k], syms[k])));
t.build = await ms(() => buildSnapshot(root, undefined));

console.log(`files=${n} cpus=${os.cpus().length}`);
for (const [k, v] of Object.entries(t)) console.log(`${k.padEnd(8)} ${v.toFixed(1).padStart(8)} ms  ${(v / n).toFixed(3).padStart(7)} ms/file`);
fs.rmSync(root, { recursive: true, force: true });
