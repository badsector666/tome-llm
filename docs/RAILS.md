# Rails: output and thinking tokens

Tome's index cuts **input** tokens. The rails cut **output and thinking** tokens by moving decisions out of the model and into deterministic tools, so a weak or low-effort model only has to pick, not plan. No model is called inside tome.

Principle: a **highway** is a tool that does the work or hands over the next step; a **guardrail** blocks the expensive alternative. Instructions are a fallback, not the mechanism.

| Waste | Highway | Guardrail |
|---|---|---|
| Planning, deliberation | `tome task "<goal>"`: lane, context, exact `next:` calls | every result ends with `next:` |
| Choosing / retyping refs | `A`/`B`/`C` letters (per session) | none needed |
| Rewriting whole files | `edit` (one symbol), `insert`, `delete`, `replace` | hook blocks whole-file Write over ~600 tokens |
| Echoing code back | one-line acks: `ok edit a.ts:fn L5-9→L5-11 +2/-0 h:ab12cd34` | nothing to paraphrase |
| Mechanical changes | `refs`, `rename`, `batch` | dry run first; collisions refused |
| Reading logs | `check`: PASS, or FAIL + first errors + symbols | capped by token budget |
| Whole-file reads | `slice`, `focus` | hook blocks unranged Read over ~3000 tokens |
| Narration, recaps | output contract in AGENTS.md | terse tool replies |
| Thinking level | per-lane effort/tier hints; `tome profile` | `maxEffortLevel` cap |

## Commands

```
tome task "<goal>" [--budget N] [--json]
tome slice <ref>                 # prints h:hash
tome edit <ref> [--expect h:x] [--verify]   # new body on stdin
tome insert <ref> < code         # new symbol after <ref>
tome delete <ref> [--force]      # refused while still used
tome replace <path> --old X --new Y          # X must occur once
tome refs <name> [--all]         # code only; --all adds strings/comments/templates
tome rename <from> <to> [--apply] [--all]    # dry run by default
tome check [test|typecheck|check|lint|build] [--budget N]
tome batch                       # JSON ops on stdin, all-or-nothing
tome hooks install|uninstall|print [--shared|--user]
tome profile low|mid|high [--write] [--shared|--user]
tome stats [--json] [--reset] [--goals]
tome help explore|edit|check|hooks|profile
```

Every command except `task`, `refs`, `check`, `hooks`, `profile`, `stats` and `help` has an MCP tool of the same name (`tome_edit`, …).

## Lanes

`review`, `rename`, `debug`, `test`, `edit`, `lookup`. Rules are ordered keyword tables in `src/lane/classify.ts` (English); a goal that starts with add/implement/create/write/support/improve is an `edit` (or `test` if it mentions tests) even when it mentions errors or renames. `src/lane/lanes.ts` holds each lane's token budget, effort (low/medium), model tier (small/mid) and `next:` template. A labelled corpus (`test/fixtures/lane-corpus.ts`) is split into DEV (rules were tuned on it, 99.7%) and three holdouts written after the rules and scored once before any change: 100.0% (59/59), 100.0% (30/30) and 100.0% (55/55). The author knew the rules, so treat these as optimistic. `tome stats --goals` exports real goals logged by `tome task` for a fresh holdout. Known label-ambiguous cases remain ("why are emails landing in spam").

## Guarantees

- A rejected edit writes nothing. Causes: stale hash, ambiguous or missing symbol, declaration broken, bracket balance changed (strings and comments masked), verify failed (unless the check was already failing before the edit, which is reported).
- `rename` and `batch` restore every touched file on any failure; `rename` refuses names already defined (checked against live files) and names that are not symbols.
- CRLF files stay CRLF; file modes are preserved; nothing outside the project root is touched.
- Hooks fail open: any internal error allows the tool call. `TOME_HOOKS=off` disables them.

## Host settings (verified against code.claude.com/docs on 2026-11-08)

- Hook format: `hooks.PreToolUse[{matcher:"Write|Read", hooks:[{type:"command", command}]}]`; exit code 2 blocks and sends stderr to the model. Installed to `.claude/settings.local.json` by default (`--shared` = `.claude/settings.json`, `--user` = `~/.claude/settings.json`).
- `tome profile --write` sets `effortLevel`, `maxEffortLevel` (applies to every model from project/local settings), and the `env` keys `MAX_THINKING_TOKENS`, `CLAUDE_CODE_MAX_OUTPUT_TOKENS`. Current models cannot turn thinking off, so effort is the real lever; `MAX_THINKING_TOKENS` only affects models with a fixed budget. If a host renames a key, fix it in `src/profile/table.ts`.
- The Read/Write `tool_input` fields the hook relies on (`file_path`, `offset`, `limit`) match the tool schemas; they are not spelled out in the hooks page, so the hook fails open if they change.

## Measuring

- `bun run bench:rails`: token cost of the rails path vs reading a whole file and rewriting it, on real symbols. Currently input −39%, output −80% on this repo (files here are small by rule, so repos with big files gain more). It is a cost model, not a success rate.
- `tome stats`: tokens tome delivered per tool and lane (estimates). `--goals` exports the distinct goals logged by `tome task` for classifier holdouts.

## Limits worth knowing

- `rename` is whole-word over indexed files. Comments, strings and templates are skipped and reported (Ruby included). A local that shadows the symbol (parameter, `let/const/var`, `catch`, destructure, Python assignment) is left alone, but detection is heuristic. JS/TS `let`/`const` shadow only their block and an arrow parameter only its arrow; `var`, `function`, `catch`, destructuring, other languages and class fields keep function-wide or no scoping.

## What the guards do not catch

Measured by `bun run fuzz` (seeded mutations of real edits, TypeScript compiler as independent oracle; 0 safety violations over 3×2,500 operations). Brackets, quotes and conflict markers are checked in every language. For JS/TS (Bun's parser), Python, Ruby and Go (when `python3`, `ruby`, `gofmt` are installed) an edit that breaks a file that parsed before is also refused. C#, Kotlin and Swift use tree-sitter (`pip install tree-sitter tree-sitter-language-pack`); Java, C/C++, Rust and PHP use their compiler front end (`javac`, `gcc`/`g++`, `rustc`, `php -l`) and an edit is refused when it adds syntax-looking errors. Semantic errors are ignored, so a file that already has missing headers is not blocked. Residual holes: any language whose parser is not installed accepts a balanced junk line, a duplicated line or a truncated body; semantic errors (wrong name, type errors) are never seen. Use `--verify` (runs your typecheck, rolls back on a new failure) for those.

## Fuzz

`bench/fuzz/` is the safety fuzz described above.
- `check` runs only a package.json script, Makefile target, or the standard cargo/go/pytest command.
- `verify` defaults to the `typecheck` script; projects without one skip it (reported in the ack).
