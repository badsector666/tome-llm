# tome — agent guide

<!-- tome:begin -->
## Working in this repo with Tome
Token-budgeted code index for LLMs. Use it instead of reading files. (No global install? `bunx tome-llm` or `npx tome-llm`.)

### Fast path
1. `tome status` (not ready → `tome init`), then `tome task "<goal>"` → lane, context, exact `next:` calls. `A`/`B`/`C` are valid refs.
2. `tome slice <ref>` (prints `h:hash`) → `tome edit <ref> --expect h:hash`, ONLY the new body on stdin. One line: `tome replace <path> --old X --new Y`.
3. `tome check test` → short PASS/FAIL digest; never run tests and read the log yourself.
More: `tome help explore|edit|check|hooks|profile`.

### Output contract
- Never rewrite or read a whole file; edit a symbol or string, read slices.
- No restating the task, narration or recap. Work silently; reply with one line: what changed, where. Give refs, not pasted code.

### Project map
- `src/` — TypeScript
- `bench/` — JavaScript
- `test/` — TypeScript
- `docs/` — Markdown
- `scripts/` — JavaScript

Entry points: `./dist/cli.js`

### Run
- `bun run test` → `bun test`
- `bun run build` → `bun scripts/build.js`
- `bun run check` → `bun scripts/check-loc.js && bun test`

MCP (if connected via `tome mcp`): `tome_detect` `tome_init` `tome_update` `tome_position` `tome_focus` `tome_slice` `tome_cascade` `tome_diff` `tome_git_delta` `tome_task` `tome_edit` `tome_insert` `tome_delete` `tome_replace` `tome_refs` `tome_rename` `tome_check` `tome_batch`
<!-- tome:end -->
