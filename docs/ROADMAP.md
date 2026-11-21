# Roadmap

Only work that is not done yet. Finished work is in [CHANGELOG.md](./CHANGELOG.md); how the rails work is in [RAILS.md](./RAILS.md).

## Accuracy

- **Compiler-grade grading for C#, Kotlin and Swift.** Tree-sitter now grades intact declarations even in files with localized errors, but a `#if` that splits a type's braces still hides the whole type. Roslyn, kotlinc and swiftc front ends would recover those. Grader hook: `bench/oracle/lang/run.mjs` (`ORACLES`). The 16 languages added in 1.6.0 have tree-sitter graders but only fixture corpora; real corpora need `FULL=1`.
- **Remaining unscanned constructs** ([LANGUAGES.md](./LANGUAGES.md#known-limits)): C/C++ template-heavy headers and C#/Swift accessors. Kotlin multi-line expression bodies and Ruby `%w[]`/`%q{}` literals are fixed.
- **Project-file-aware import edges for C# and Swift.** 1.6.0 added path-convention resolution; mapping namespaces through `.csproj` and modules through `Package.swift` still needs those files parsed at snapshot time.

## Performance

- **`init` throughput**: ≈ 3 ms per file for PHP, 3 ms for Go on one core (Go standard library, 14k files, 43 s). Profile the per-line rule matching and consider parallel workers for the extract stage.

## Product

- **Hosts other than Claude Code.** Hooks and `profile --write` target Claude Code. Verify the equivalent hook/settings mechanism for each other host from its docs before adding an emitter; AGENTS.md already reaches hosts that read it.
- **Classifier holdouts from real goals.** `tome stats --goals` exports distinct goals logged by `tome task`; grow a labelled holdout from those. Remaining misses are measurement-style reports ("off by a cent", "drifts") and label-ambiguous "why" questions.
- **Hook thresholds from data.** The 600/3000-token defaults are guesses. Blocks are logged (`tome stats` shows `hook_block_*`); collect a week of real sessions, then set defaults so false blocks stay under 2%.

## Deliberately out of scope

- Real-model replay and billed thinking-token import were removed in 1.7.0: they needed an API key and host-reported thinking tokens that are not available here. Local token estimates and the scripted-agent tests remain.
