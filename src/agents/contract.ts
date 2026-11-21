/** Fast path and output contract for the generated AGENTS.md. Every line costs tokens in every session: rare commands live in `tome help <topic>`. */

export const CONTRACT: string[] = [
  "### Fast path",
  "1. `tome status` (not ready → `tome init`), then `tome task \"<goal>\"` → lane, context, exact `next:` calls. `A`/`B`/`C` are valid refs.",
  "2. `tome slice <ref>` (prints `h:hash`) → `tome edit <ref> --expect h:hash`, ONLY the new body on stdin. One line: `tome replace <path> --old X --new Y`.",
  "3. `tome check test` → short PASS/FAIL digest; never run tests and read the log yourself.",
  "More: `tome help explore|edit|check|hooks|profile`.",
  "",
  "### Output contract",
  "- Never rewrite or read a whole file; edit a symbol or string, read slices.",
  "- No restating the task, narration or recap. Work silently; reply with one line: what changed, where. Give refs, not pasted code.",
  "",
];
