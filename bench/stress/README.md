# Stress rounds: what must never break

Each round states an invariant, tries hard to violate it, and reports every violation. Run all: `bun run stress`
(add `-- --full` for the 20k-file scale run). Every finding below was fixed and is pinned by a regression test in `test/`.

| # | pressure | invariant | worst thing it found (v0.3.2 → fixed) |
|---|---|---|---|
| 1 | budgets 1–800 tokens | the *delivered text* never exceeds the budget; reported use == actual | separators and Δ line were uncounted (context 1 token over budget while reporting success); header ignored tiny budgets; remaining budget went negative |
| 2 | malformed / adversarial source | never throws, never hangs, ranges valid | **ReDoS in the import regex** (6.2 s for a 16k-line file); quadratic regex-literal handling; quadratic end-line scans on unclosed declarations (all hung) |
| 3 | 1k–20k files (240k symbols) | focus p50 ≤ 400 ms, cold CLI ≤ 6 s | at 20k files: focus 2.2 s, `slice` 1.1 s, cascade 14 s (snapshot re-parsed per call, per-query word index) → 0.37 s / 0 s / 0.9 s |
| 4 | parallel processes, `kill -9`, corrupt files | snapshot never torn; history never wiped; no stack traces | history wiped by concurrent writers (22k torn reads); `{}` / `[]` snapshots crashed with `TypeError`; temp files leaked |
| 5 | symlinks, FIFOs, 150 MB / binary files, odd names, `.gitignore` | never read outside the root; never crash | **`slice` followed symlinks out of the project** (also in earlier versions); `init` crashed on a huge file; ignored dirs were indexed; depth capped at 12 |
| 6 | hostile CLI args and JSON-RPC | the MCP server never dies | **`{"method": 5}` killed the server**; last message without newline dropped; NaN/∞ budgets |
| 7 | ranking properties | deterministic; bigger budget keeps what a smaller one delivered | clean (99.98% monotone) |
| 8 | 3000 real JS/TS files vs the TypeScript AST | recall ≥ 97% on source | methods lost in classes with `extends Base<{ … }>` headers; `export var/let` → recall 98.1% → 99.3% |
| 9 | random edit sequences | incremental `update` ≡ fresh `init` | **size+mtime fast path missed same-size rewrites with a restored mtime** (`touch -r`, `rsync -t`, `cp -p`) |

| 10 | 1500 real Python files vs Python's own `ast` | recall ≥ 99% excluding same-name redefinitions | backslash-continued strings leaked bracket depth; chained constants `A = B = 1` → 100.0% |
| 11 | synthetic edits with the answer known by construction (JS + Python) | `tome diff` names exactly the edited symbol and delivers its body | clean: 100% attribution, 100% bodies, p95 ≤ 31 ms; negative control (sabotaged mapper) correctly fails |

Harness notes: rounds 3 and 6 contain the thresholds; round 8 grades source-like files only (minified bundles hold many
declarations per line and are reported, not graded). Needs Node ≥ 22.18 (or Bun); round 8 needs `typescript` installed globally.
