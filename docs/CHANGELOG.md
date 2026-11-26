# Changelog

## Unreleased
- **npm name**: published as `tome-llm` (`tome` was taken); the installed binary is still `tome`.
- **Windows correctness**: `writeAtomic` retries and replaces when rename hits EPERM; stress rounds skip symlinks, filenames and CLI argument lengths the platform forbids; harnesses use `fileURLToPath` instead of URL pathnames (no more doubled drive letters).
- **Ranking**: the exact-name bonus is word-order invariant, so "parse user" and "user parse" rank the same.
- **Kotlin extraction**: multi-line expression bodies (`fun f() = try { … } catch { … }`) now end on their last line; end-exact improved from 98.2% to 98.7% on the local Kotlin corpus.
- **Grading**: tree-sitter oracles now grade intact declarations in files with localized errors instead of dropping the whole file.
- **Project-file imports**: C# `using` and Swift `import` now resolve through `.csproj` `RootNamespace`/`AssemblyName` and `Package.swift` target paths, cached in the snapshot (schema 11) with path-convention fallback.
- **Faster checks**: `test:fast`, `check:fast`, `stress:quick` and `fuzz:quick`; stress rounds run two at a time against a cached source template, and timing limits scale with concurrency. Test scripts run files with 4 parallel workers; CLI tests use an in-process router harness (stdin/MCP tests still spawn), the CLI lazy-loads commands, `detect` no longer stats a missing snapshot twice, and fuzz change detection tracks writes through a hook instead of rescanning the corpus. `test`/`check` default to the fast suite (~30s); `test:full`/`check:full` keep the heavy property tests. `stress`, `bench`, `bench:oracle` and `bench:lang` default to smoke modes with full variants under `stress:full`, `bench:full`, `bench:oracle:full` and `bench:lang:full`. Added `ci:fast` and a GitHub Actions workflow that fails when any command exceeds 60s; `FileRefs` now declares the `shadowed` field its callers already used. JS/TS extraction now recognizes arrow functions whose type annotation contains `=>` (e.g. `const error: () => Errors = () => {}`), fixing a real-world recall gap. Test discovery ignores `bench/work/` so cloned benchmark repos are not run as project tests.
- **Build**: `bun run build` no longer fails when an editor holds a lock on `dist/` on Windows; it overwrites the known outputs instead.

## 1.7.0
- **Removed** the real-model replay benchmark (`bench/replay/`, `bench:replay`, its test) and billed-usage import (`tome stats --import`, `src/stats/usage.ts`). Neither could run here: no API key and no host-reported thinking tokens. Local token estimates, the scripted-agent tests and `tome stats --goals` remain.
- **Parser-backed syntax guard** for C#, Kotlin and Swift via tree-sitter (`src/edit/syntax-tree.ts`); skips cleanly when the bindings are absent. Compiler front ends still take precedence where installed.
- **Fast language grading**: `bench/oracle/lang/run-all.sh` uses tiny local fixtures by default (no cloning, ~200 ms of grading); `FULL=1` restores real corpora. Added graders for all 16 languages from 1.6.0 and fixed the Elixir/Haskell oracle node matching.
- **Bun runtime**: the published bundle targets Bun (`#!/usr/bin/env bun`, `engines.bun >= 1.0`); docs use `bunx tome-llm` rather than `npx tome-llm`.
- **Cross-platform tests**: file-mode assertion compares before/after instead of a Unix-only constant; odd filenames skip characters the platform cannot create; `make`-dependent test skips when `make` is absent; timing-sensitive diff/verify/agents/fuzz tests have explicit timeouts.
- Docs rewritten to match the code: no stale replay or billed-token claims, current classifier numbers, current tool count.

## 1.6.0
- **npm package**: `bun run build` produces `dist/` with three ESM bundles (`index.js`, `core.js`, `cli.js`) and a publishable manifest. The CLI runs on Node ≥ 18; the source tree still runs on Bun. `bin`/`exports` now point at `dist/`, with `prepublishOnly` wiring the build. Hooks installed from the package invoke the installed `cli.js` with the current runtime, not a hard-coded Bun path.
- **16 more languages**: Scala, Dart, Lua, Shell, Zig, Elixir, Erlang, Haskell, OCaml, Julia, R, Perl, SQL, Protobuf, Terraform and Objective-C are registered (brace, layout and dedicated scanners) with extraction tests. Snapshot schema 10.
- **C#/Swift import edges**: `using`/`global using`/aliases and `import` now resolve to local files by namespace/module path; single-segment system imports stay external.
- **Custom cascades on the CLI**: `tome cascade --plan plan.json` loads a root-confined JSON definition (silent phases, `expose`, `bodies`, `fullSkeleton` already supported by the runner).
- **Real-goal holdouts**: `tome stats --goals [--json]` exports distinct goals actually logged by `tome task`.
- **Ruby `%w[]`/`%q{}` literals** are masked, so words inside them can no longer look like declarations.
- Fixed a snapshot-cache coherency bug: a same-size rewrite within one clock tick could return stale cached bytes (mtime-only signature). The cache fingerprint now includes a cheap head hash.

## 1.5.0
- **Tool pruning** (`tome prune`): the posttool/session hooks now count which tools each session used (`.tome/guard/usage.json`). `tome prune` lists tools unused for the last N sessions (default 6; `--min N`); `tome prune apply` adds them to `permissions.deny` in the chosen settings file (`--shared`/`--user`); `tome prune restore` removes exactly what apply added and never a rule you wrote yourself. Core tools (Bash, Read, Edit, Write, Grep, Glob, Task, ...) are never proposed. Candidates are the optional built-ins, MCP tools seen before and now idle, and anything named in `--catalog A,B`. Nothing is denied without `apply`.
- Quiet when there is nothing to work with: no usage yet, too few sessions, a corrupt usage file or a missing settings file all print one line and exit 0.
- The PostToolUse hooks now match every tool (usage counting needs them all). `tome hooks install` again to pick this up.
- Tests that need a real compiler (javac, rustc, php) skip when it is not installed instead of failing; a new test pins that a missing compiler means "no opinion", never an error or a block.

## 1.4.0
Closes the two things TokenEconomizer did that Tome did not: stop failure loops, and stop re-learning environment facts. Both work from the first session (no history needed) and need no model call.
- **Failure-loop guard** (`src/guard/`, PostToolUse + PostToolUseFailure hooks): nudges on the same command failing with the same error (3rd time), the same error across different commands (4th), an identical successful call repeated (5th), and edits that leave the same failure standing (5th). A changing error is progress and is never nudged. Nudges are rationed (4-call cooldown; a rule needs 4 more sightings to repeat). `TOME_GUARD=off` disables.
- **Learned facts** (`.tome/guard/facts.json`): a command that fails and is followed within 8 calls by a working variant of the same tool (`pytest` → `python -m pytest`) becomes a fact once two sessions confirm it; a SessionStart hook states it in one line. One session is never enough.
- `tome hooks install` now installs all three hook events, still merge-safe; uninstall removes only ours.
- `bench/loop/`: the same synthetic traces through Tome's guard and TokenEconomizer's own detector. Synthetic and written by the same author as the rules: it shows behaviour on those traces, not field savings.

## 1.3.0
Found by running 1.2.1 on an unfamiliar repo (microsoft/TokenEconomizer, 214 Python files) and grading it against ground truth (`bench/gap/`): top-1 6/15 → 11/15, MRR 0.47 → 0.81; on 10 held-out queries top-1 3/10 → 8/10.
- **Recency no longer lies**: `gitLogPaths` skips bulk commits (> 30 files: imports, sweeps, the root of a shallow clone). Before, a fresh clone marked every file "recent" (+40, flat) and the test files outranked the code.
- **Roles**: test files (any language's convention) and side directories (experiments, bench, examples, scripts, docs, fixtures, vendor) are scaled down unless the query names them. Recency no longer excuses them.
- **Squashed identifiers**: query words that spell one path word (`deny list` → `denylist.py`, `loop guard` → `loopguard/`) or an abbreviated head plus an exact tail (`windows spawn` → `winspawn.py`), also across one filler word.
- **Doc summaries** (snapshot schema 8, `src/extract/docs.ts`): the header comment/docstring and each symbol's first doc line are indexed as low-weight words, so a query can find code by what it says it does, not only by what it is called. Snapshots rebuild once on upgrade.
- Known gap left: pure synonyms with no shared word (query "learn facts", code says "distill") still miss.

## 1.2.1
- Syntax guard extended to Java, C/C++, Rust and PHP via local compiler front ends (counts syntax-looking errors, refuses an increase).
- Rename: JS/TS block-scope and arrow-parameter shadows (no longer skips a whole function for one inner `const`).
- Classifier: statement rule and wider edit/debug/review vocabulary; fresh holdouts scored 76.3% before and 96.7% after.
- Fuzz corpus now includes C, Rust and PHP.

## 1.2.0

- Syntax guard: edits that break a file which parsed before are refused for JS/TS (Bun parser), Python, Ruby and Go (system tools when present). Fuzz: junk-line acceptance on those languages dropped from 100% to 0%.

Proof and hardening for the rails.

- **Safety fuzz** (`bun run fuzz [iterations] [seed]`, plus a 500-operation test): seeded random edit/insert/delete/replace/rename/batch/hook calls on this repo's TypeScript and small Python, Go, Java and Ruby files. Contract: a rejected call writes nothing; an accepted one touches only its file and keeps bracket balance, quote parity and line endings; a failed batch restores everything; rename → reverse rename restores every byte; the hook never throws. 0 violations over 3 × 2,500 operations on fresh seeds. It also measures, with the TypeScript compiler as an independent oracle, how often an accepted edit still adds syntax errors (see [RAILS.md](./RAILS.md#what-the-guards-do-not-catch)).
- **Guards the fuzz found missing**: `replace` now has the balance guard (`--force` overrides; non-code files exempt); brackets inside JS/TS template interpolations (`${ … }`) are counted; quote parity is checked for languages where quotes always pair; merge-conflict markers are refused.
- **Scope-aware rename/refs**: a function that declares its own `name` (parameter, local, catch, loop variable) is left alone and reported; type annotations and defaults named like the symbol are not mistaken for shadows (JS/TS, Python, Java/C-family typed parameters, Go, Rust). Ruby now has a mask (strings/comments/heredocs skipped).
- **Replay benchmark** (`bun run bench:replay`): 8 fixture tasks (edit, debug, rename), two arms (plain read/write/run tools vs tome only), billed usage and pass rate per arm; the loop, arms, scoring and report are tested with scripted agents; running it needs `ANTHROPIC_API_KEY` and `BENCH_MODEL`.
- **Classifier**: English only; word lists in `src/lane/vocab.ts`; 336 labelled goals (dev 99.6%, fresh holdout 76.2% measured before any tuning; most misses are bug reports with no keyword).

## 1.1.0

Rails for weak and low-effort models: tome now reduces output and thinking tokens, not only input. Design and guarantees: [RAILS.md](./RAILS.md).

- **Lanes**: `tome task "<goal>"` / `tome_task` classifies a goal (English rules, no model), returns budgeted context, an effort and model-size hint, exact `next:` calls and `A`/`B`/`C` choices (per session). Spends at most 250 tokens when the goal already names a symbol. Symbols are ranked with the same scorer as files.
- **Guarded edits** (CLI + MCP): `edit` (one symbol body, hash-checked, `--verify` runs typecheck and rolls back), `insert`, `delete` (refused while used), `replace` (unique string). Rolled back, never half-written, on: stale hash, ambiguity, broken declaration, unbalanced brackets, failed verify. One-line acks.
- **Deterministic ops**: `refs` (code only; strings/comments/templates reported, `--all` includes them; definitions first), `rename` (dry run by default, collision-guarded, code only), `check` (package.json script, Makefile, cargo, go, pytest; capped PASS/FAIL digest with failing symbols), `batch` (edit/insert/delete/replace/rename, all-or-nothing).
- **Enforcement**: `tome hooks install|uninstall|print` (Claude Code PreToolUse; blocks whole-file Write over ~600-token files and unranged Read of ~3000-token files; defaults to `.claude/settings.local.json`; blocks are logged for tuning). `tome profile low|mid|high` writes `effortLevel`, `maxEffortLevel` and output caps.
- **Proof**: `tome stats` (tokens tome delivered per tool/lane; `--import usage.json` adds billed usage), `bun run bench:rails` (input −39%, output −80% on 30 single-symbol edits).
- **Docs/agents**: AGENTS.md block is now 374 tokens (was 817 at one point in development) and points to `tome help <topic>` for rare commands.
- `slice` returns `hash`; extractors expose `maskLines`; `src/core/confine.ts` is the shared path guard.
- Fixed: CLI flags `--expect`, `--old`, `--new`, `--import` are parsed as values.

## 1.0.0

First stable release.

- **Languages**: native, dependency-free extractors for Go, Rust, Java, Kotlin, C#, Swift, PHP, Ruby and C/C++ (on top of JavaScript/TypeScript and Python), each graded against an independent parser; import edges for Go, Rust, Java, Kotlin, PHP, Ruby, C/C++. Hostile-input guarantees are tested for every extractor. See [LANGUAGES.md](./LANGUAGES.md) and [BENCHMARK.md](./BENCHMARK.md).
- **Engine**: one scope-aware scanner (`src/extract/gen/`) driven by per-language rule tables, with a configurable comment/string masker, bounded bracket scans, `#if`-branch pruning, and a Ruby keyword-block engine.
- Snapshot schema 7 (older snapshots rebuild automatically).
- Language graders: `bench/oracle/lang/` (`run-all.sh`, one oracle per language family); retrieval oracle requires TypeScript 5.x.
- Stress suite runs on Bun (11 rounds pass).

## 0.4.0

- **Diff-aware focus**: `tome diff [ref]` / MCP `tome_diff` / API `materializeDiff`: changed symbols (innermost, `Class.method`), their bodies, importers that use the changed names, and the tests that cover them, under an exact budget. Verified on 240 synthetic edits: 100% attribution and body delivery, p95 ≤ 31 ms.
- Language registry and Python support (verified against `ast`).
- Ranking: qualified-name precision judged on the member's own name; import boost is `max` + a small bonus.

## 0.3.4

- `tome agents` / `tome init --agents`: create or refresh `AGENTS.md` and `llms.txt` from a managed block; existing content, line endings, BOM, mode and symlinks are preserved; `--check` and `--print` never write.

## 0.3.3

Hardening from nine stress rounds: hard budgets measured on delivered text; linear-time scans (no ReDoS); cached snapshot, lazy word index and pre-filter for 20k-file repos; atomic writes and locked history; realpath-confined `slice`; validated MCP requests; incremental `update` keyed on size + mtime + ctime.

## 0.3.2

Scope-aware extractor (class members as `Class.method`, real end lines, comment/string/regex masking), ranking v2 (identifier words, IDF, stemming), cascade that delivers symbol bodies, `slice` accepts `Class.method`, oracle matrix harness.

## 0.3.1 and earlier

Class method extraction, `cascade` (survey/select/isolate), blended token estimator, snapshot + position + orchestrator, incremental update, git delta, watch, pack, MCP, receipts, `slice`.
