# Tome

**A zero-dependency tool that gives any LLM a precise position in a codebase with the smallest possible token budget.**

Tome is a tool, never a project dependency. It keeps a snapshot in `.tome/` (auto-gitignored), ranks files and symbols for a task, and hands back only what fits a hard token budget. It also cuts the model's **output and thinking** tokens with deterministic rails (see [docs/RAILS.md](docs/RAILS.md)), so weak or low-effort models can rely on tooling instead of instructions.

Supported languages (symbols, exact line ranges, import edges): JavaScript/TypeScript, Python, Go, Rust, Java, Kotlin, C#, Swift, PHP, Ruby, C/C++, Scala, Dart, Lua, Shell, Zig, Elixir, Erlang, Haskell, OCaml, Julia, R, Perl, SQL, Protobuf, Terraform, Objective-C. See [docs/LANGUAGES.md](docs/LANGUAGES.md) and [docs/BENCHMARK.md](docs/BENCHMARK.md).

## Quick start

```bash
tome init                 # full snapshot
tome update               # incremental (only changed files)
tome status               # ready? + git delta
tome task "fix login bug"     # START HERE: lane, context, and the exact next calls
tome focus "auth" --budget 600
tome cascade "fix login bug"   # 3 passes (survey → select → isolate) under one budget
tome cascade --plan plan.json   # custom phases from a JSON definition (root-confined)
tome stats --goals              # real goals logged by `tome task`, for classifier holdouts
tome slice src/a.ts:fn         # one symbol body, budgeted (methods: path:Class.method)
tome diff [ref]                # changed symbols + bodies + importers + tests (vs HEAD, or merge-base of ref)
tome edit src/a.ts:fn < body   # replace one symbol (hash-guarded); also: replace, insert, delete, refs, rename, check, batch
tome hooks install             # Claude Code: block whole-file Write/Read of big files, nudge failure loops, state learned repo facts
tome help edit|explore|check|hooks|profile
tome agents                    # create/refresh AGENTS.md + llms.txt (managed block only; never overwrites yours)
tome position                  # ultra-compact cursor (last focus + git delta)
tome mcp                       # stdio MCP server
```

Requires [Bun](https://bun.sh) ≥ 1.0 to run from source. No `npm install` step: there are no runtime dependencies.

### Install from npm

The published package ships prebuilt ESM bundles and runs on **Bun ≥ 1.0** (Bun is both the build and runtime):

```bash
bun add -g tome           # or: bunx tome init
tome init
tome task "fix login bug"
```

```ts
import { init, update, materialize } from "tome";
```

Build the bundle locally with `bun run build` (output in `dist/`). `npm install -g tome` also works when Bun is on PATH.

## Guarantees

- The budget is a hard limit on the text actually delivered.
- Linear-time scans with per-file work budgets; hostile source, huge or binary files and odd file systems never crash or hang it (`bun run stress`).
- `update` is equivalent to a fresh `init` (property-tested) and safe under concurrent use and crashes.
- Nothing outside the project root is read or written; `slice` and every edit are realpath-confined.
- Edits never leave a file half-changed: a bad edit (stale hash, unbalanced brackets, broken declaration, failed verify) is rolled back before anything is written, and `rename`/`batch` are all-or-nothing.

## MCP tools

```
tome_detect    tome_init    tome_update    tome_git_delta
tome_position  tome_focus   tome_slice     tome_cascade   tome_diff
tome_task      tome_edit    tome_insert    tome_delete    tome_replace
tome_refs      tome_rename  tome_check     tome_batch
```

```json
{ "mcpServers": { "tome": { "command": "bunx", "args": ["tome", "mcp"] } } }
```

From source: `{ "command": "bun", "args": ["/path/to/tome/src/cli/main.ts", "mcp"] }`.

## Programmatic

```ts
import { detect, init, update, materialize, positionString, gitDelta } from "tome";

if (!detect().ready) await init();
await update();                       // cheap incremental
const mat = materialize(process.cwd(), { query: "focus", maxTokens: 500 });
// mat.context  → what the LLM sees
// mat.position → the cursor that travels between turns
```

## Project layout

```
src/snapshot/   build & maintain the index: detect, init, update, watch, walk, hash
src/extract/    language registry; JS/TS and Python extractors; gen/ = the shared scanners,
                per-language rule tables, Ruby/Lua engines, layout specs, import resolvers
src/core/       position, rank, imports, pack, focus, slice, history, delta, workspace
src/campaign/   multi-pass runs: plan (survey → select → isolate), run, report
src/lane/       task lanes: classify, lane table, A/B/C choices, `tome task`
src/edit/       guarded edits: edit, insert, delete, replace, balance, verify
src/ops/        refs, rename, check (+ ecosystem detection), batch, masked scanning
src/hooks/      Claude Code PreToolUse hook + merge-safe install of all hooks
src/guard/      failure-loop rules, learned environment facts, tool-usage counting + idle-tool pruning, PostToolUse/SessionStart hooks
src/profile/    effort/output profiles;  src/stats/  usage log (delivered-token estimates)
src/cli/        main (router), commands, context-commands, lane/ops/guard commands, help, args
src/adapters/   git, mcp/{server, definitions, handlers}
test/           one *.test.ts per area, run against throwaway fixture projects
bench/          retrieval + language accuracy graders (oracle/), stress rounds (stress/), peer suite (run.ts)
docs/           RAILS, LANGUAGES, BENCHMARK, COMPARISON, ROADMAP, CHANGELOG
```

## Development

```bash
bun run build          # produce the publishable dist/ package (ESM, Bun ≥ 1.0)
bun run test           # fast correctness suite (~30s; fixtures in the OS temp dir)
bun run test:full      # adds the heavy property tests (fuzz, 150-file diff, ranking brute force)
bun run check-loc      # enforces ≤100 effective lines per source file
bun run check          # check-loc + fast tests
bun run check:full     # check-loc + full tests
bun run stress         # fast stress smoke: 5 rounds, tiny samples (~24s)
bun run stress:quick   # smaller samples, 2 rounds in parallel
bun run stress:full    # all 11 escalating rounds (needs `npm i -g typescript@5` for rounds 7, 8 and 11)
bun run bench          # self-only retrieval smoke, no clones (~8s)
bun run bench:oracle   # 1-query AST-oracle smoke (~56s); bench:oracle:full for the 100-query matrix
bun run bench:lang     # offline extractor fixtures (~14s); bench:lang:full for real corpora
bun run bench:rails    # token cost of the rails path vs read-whole-file / rewrite-whole-file

bun run fuzz           # seeded safety fuzz of edit/insert/delete/replace/rename/batch/hook; exit 1 on any violation
bun run fuzz:quick     # 20 operations instead of 100
bun run ci:fast        # local mirror of the GitHub Actions gate: every command under 60s
```

`.github/workflows/fast.yml` runs `ci:fast` on every push and PR; it fails if any command exceeds 60s. The local script clears stale `tome-*` temp projects first, since interrupted runs otherwise slow later filesystem scans.

Package test scripts run files with 4 parallel workers and a 60s per-test timeout. CLI tests call the router in-process (`test/cli-harness.ts`); stdin-driven hook and MCP-stdio tests still spawn a real process. The full property suite exceeds a minute on a 2-core Windows box, so the default `test`/`check` commands run the fast suite and `test:full`/`check:full` keep the deep checks.

Speed knobs: `TOME_FAST=1` skips heavy tests, `TOME_FUZZ_OPS=N` sets the fuzz count,
`TOME_STRESS_TINY=1` runs the fast stress smoke, `TOME_STRESS_QUICK=1` shrinks stress samples, `TOME_STRESS_JOBS=N` sets parallel rounds (default 2),
`TOME_STRESS_LIMIT_MS=N` raises the hostile-source time limit, and `TOME_STRESS_FOCUS_MS=N` raises the scale-round focus p50 limit on slower machines.

## Design rules enforced

1. O(1) after bootstrap
2. Pareto + compound
3. Strict granular files (≤100 effective lines)
4. Auto everything (init, update, detect, gitignore, tests, optional human summary)
5. Agnostic / isomorphic core
6. Zero dependencies

## License

MIT
