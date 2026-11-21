# Oracle matrix: did Tome find the right thing?

Ground truth comes from the **TypeScript compiler AST**, never from Tome's own extractor, so it cannot grade itself.
Needs `typescript` 5.x (dev-time only; Tome stays zero-dep): `npm i -g typescript@5` (version 7+ has no JS API). Run with Bun (or Node ≥ 22.18) and a POSIX `cp`.

```bash
node bench/oracle/matrix.mjs                       # this repo × this repo (quick sanity)

# compare versions: every tool runs on every code base
node bench/oracle/matrix.mjs \
  --tools mine=/path/tome-a,yours=/path/tome-b \
  --codes a=/path/tome-a,b=/path/tome-b,lib=/path/to/any/js-or-ts/dir \
  --shared a,b                                      # same questions on both Tome trees
node bench/oracle/report.mjs bench/results/oracle-*.json

node bench/oracle/matrix.mjs ... --heldout --seed 7 # unseen phrasings, raw identifiers, partial names
```

A tool is any checkout exposing `src/index.ts` with `init`, `update`, `loadSnapshot`, `materialize`, `runCampaign`
and `defaultCascade` (or `defaultHunt`). Cells are copied to the OS temp dir; your trees are never written to.

## What is measured

| metric | meaning |
|---|---|
| recall / start / end | declarations the extractor found / with the exact first line / exact last line |
| bogus | index entries whose name is not a declaration anywhere in the AST (call statements, etc.) |
| hit@1/3/5, MRR | rank of the defining file for a query built from the symbol's name |
| sym@400 / sym@800 | the symbol's signature is in the context actually delivered at that token budget |
| cascade | same, for the multi-pass run; `bodies` = the full declaration text was delivered; `dups` = repeated file blocks |
| GAP | mean(1−recall, 1−hit@3, 1−sym@400, 1−end-line accuracy); lower is better |

Query styles: `terse` (name in words) and `conv` (three conversational templates); `--heldout` swaps in `camel`, `nl`
(five other phrasings) and `partial`. Sampling is seeded, so runs are reproducible. History is cleared between queries.

## Known limits
- One symbol identity per `path:name`: getter/setter pairs collide.
- The token column is each tool's own estimator; the harness also records a transparent proxy (identifier pieces ≈ 6 chars,
  punctuation = 1) but it is a proxy, not a tokenizer.
- Declarations are "API surface" (module level + class members); nested helpers count as legitimate extras, not bogus.

## Language graders (`lang/`)

Extraction accuracy for every non-JS/TS language, against an independent parser. One command, skipping toolchains you do not have:

```bash
bash bench/oracle/lang/run-all.sh                  # writes bench/results/languages.md
LANGS="go java" N=500 bash bench/oracle/lang/run-all.sh
bun bench/oracle/lang/run.mjs <go|rust|java|php|ruby|c|cpp|csharp|kotlin|swift> [N]
```

| Language | Reference | Toolchain needed |
|---|---|---|
| Go | `go/ast` (`go-oracle.go`) | `go` |
| Rust | `syn` (`rust-oracle/`) | `cargo` (first run builds the oracle) |
| Java | `javac` Trees API (`JavaOracle.java`) | JDK incl. `lib/src.zip` |
| PHP | nikic/PHP-Parser (`php-oracle.php`) | `php` (the script clones the parser) |
| Ruby | Ripper (`ruby-oracle.rb`) | `ruby` |
| C, C++ | libclang (`c-oracle.py`) | `python3` + `pip install libclang` or `apt install python3-clang` |
| C#, Kotlin, Swift | tree-sitter (`ts-oracle.py`) | `python3` + `pip install tree-sitter tree-sitter-language-pack` |

Output per language: recall excluding same-name redefinitions, exact start/end line rates, extra symbols, per-kind recall, the most common misses with a source line, and per-kind start/end mismatches. Corpora are cloned under `bench/work/lang/` (gitignored); override with `GO_CORPUS`, `RUBY_CORPUS`, `JAVA_CORPUS`, `RUST_CORPUS`, `PHP_CORPUS`, `C_CORPUS`, `CPP_CORPUS`, `CS_CORPUS`, `KT_CORPUS`, `SWIFT_CORPUS` (comma-separated directories). Files a reference parser cannot parse (and, for tree-sitter, files with grammar errors) are not graded.

`imports-check.mjs <id> <root>` prints the import resolve rate and sampled resolved/unresolved pairs for review (there is no independent parser for edges).
