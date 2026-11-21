# Benchmarks

Everything here is reproducible from this repository. Numbers were measured on the 1.6.0 build; re-run the graders after any change to extraction or ranking.

## Extraction accuracy

Each extractor runs on real files and is compared with an independent parser. **Recall** is measured on declarations whose name is unique in the file (overloads/redefinitions share one key by design and are counted separately); **start/end** are exact line matches on those.

| Language | Reference parser | Files graded | Declarations | Recall | Start exact | End exact |
|---|---|---|---|---|---|---|
| JavaScript / TypeScript | TypeScript compiler API | 2 861 | 11 063 | 99.1% | 99.4% | 99.5% |
| Python | `ast` | 1 500 | 28 232 | 100.0% | 99.5% | 99.5% |
| Go | `go/ast` | 1 500 | 73 042 | 100.0% | 100.0% | 100.0% |
| Rust | `syn` | 1 109 | 24 887 | 100.0% | 100.0% | 99.9% |
| Java | `javac` | 1 500 | 31 964 | 99.9% | 100.0% | 99.5% |
| PHP | nikic/PHP-Parser | 1 500 | 6 851 | 100.0% | 100.0% | 100.0% |
| Ruby | Ripper | 1 357 | 22 944 | 98.3% (98.8% matching `A::B` by suffix) | 100.0% | 98.6% |
| C | libclang 18 | 226 | 13 230 | 99.2% | 99.4% | 99.3% |
| C++ | libclang 18 | 98 | 1 761 | 98.7% | 99.9% | 99.1% |
| C# | tree-sitter | 207 | 1 691 | 99.0% | 99.7% | 99.9% |
| Kotlin | tree-sitter | 463 | 4 849 | 97.8% | 100.0% | 98.3% |
| Swift | tree-sitter | 41 | 1 204 | 96.7% | 100.0% | 98.9% |

The 16 languages added in 1.6.0 have tree-sitter graders but only tiny local fixtures (2 files each), so their numbers are smoke checks, not accuracy claims. `FULL=1 bash bench/oracle/lang/run-all.sh` clones real corpora for them.

Corpora: Go, Rust and Ruby standard libraries; the JDK's `java.base`/`java.desktop`/`java.xml` sources; Symfony and PHP-Parser; Redis (C); LevelDB (C++); Newtonsoft.Json (C#); koin and kotlinx-datetime (Kotlin); Alamofire (Swift); 3 000 JS/TS files from global npm packages (minified bundles are listed but not graded).

Honest caveats:
- **C#, Kotlin, Swift** are graded against tree-sitter grammars, not compiler front ends. Declarations inside parser ERROR nodes are skipped, while intact declarations in the same file are still graded. A `#if` that splits a type's braces can swallow the whole type, so those files contribute few declarations; compiler front ends would recover them (see [ROADMAP.md](./ROADMAP.md)).
- **C/C++** libclang skips inactive `#if` branches and unresolved templates; Tome indexes what the text shows, so it reports extra symbols there (1 044 in the C sample). The grader prints extras and mismatches by kind so they can be reviewed.
- Samples are seeded and fixed; the corpora differ per machine only by version.

Reproduce one language: `bun bench/oracle/lang/run.mjs go 1500`. Reproduce all (offline, uses local fixtures for tree-sitter languages, skips missing toolchains, writes `bench/results/languages.md`): `bash bench/oracle/lang/run-all.sh`. Add `FULL=1` to clone real corpora instead. Setup per toolchain: [bench/oracle/README.md](../bench/oracle/README.md).

## Retrieval quality (JS/TS oracle matrix)

For every unique declaration sampled from the TypeScript AST, the query is its name in words (terse) or three conversational phrasings; the harness checks whether the defining file ranks in the top 1/3/5 and whether the symbol is inside the context actually delivered at a token budget. `bun run bench:oracle` (this repo × this repo, 600 queries):

| metric | result |
|---|---|
| extractor recall / start / end | 99.2% / 100.0% / 99.8% |
| defining file hit@1 / @3 / @5 | 78.5% / 89.0% / 97.0% (MRR 0.854) |
| symbol in delivered context @400 / @800 tokens | 93.5% / 97.0% |
| cascade @800: symbol in context / duplicate file blocks per query | 93.5% / 0.00 |
| init / no-change update / focus (median) | 207 ms / 6 ms / 9 ms on 153 files |

The "bogus" column (18) counts names from this repo's Go/Ruby/PHP/Rust graders under `bench/`, which a JS AST oracle cannot know; they are real declarations.

## Speed

`tome init` on a single core (cold, including hashing, symbols, imports and edges):

| Repository | Code files | Symbols | `init` |
|---|---|---|---|
| Ruby 3.2 stdlib | 906 | 12 844 | 1.1 s |
| Redis | 863 | 25 029 | 3.8 s |
| Rust `library/` | 1 380 | 38 069 | 6.0 s |
| Symfony `src/` | 4 836 | 21 034 | 14.5 s |
| JDK subset | 7 253 | 141 706 | 18.6 s |
| Go standard library | 14 255 | 219 940 | 43.3 s |

`update` after small edits is incremental (milliseconds). Throughput work is on the [roadmap](./ROADMAP.md).

## Robustness

`bun run stress` runs 11 rounds (budgets, hostile source, scale to 20k files, concurrency and corruption, filesystem hostility, hostile CLI/MCP input, ranking properties, real-world JS/TS differential, incremental ≡ fresh, Python differential, diff-aware focus). All 11 pass on 1.7.0 (verified in `stress:quick` mode); see [bench/stress/README.md](../bench/stress/README.md) for what each round found. `bun test` has 383 tests; `bun run check-loc` enforces ≤100 effective lines per source file.

## Peer comparison

Published claims only, not measured here: [COMPARISON.md](./COMPARISON.md). A live head-to-head harness exists (`bun bench/run.ts`) but needs the peers installed.
