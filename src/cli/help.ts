/** `tome help <topic>`: the rarely used commands live here so AGENTS.md can stay small. */

export const TOPICS: Record<string, string> = {
  explore: [
    "tome focus \"<task>\" --budget 800   ranked files and signatures (--receipt shows why)",
    "tome cascade \"<goal>\" --budget 1200   survey → select → isolate in one budget",
    "tome cascade --plan plan.json   custom phases (id, goal, budget, query, paths, expose, silent, bodies; fullSkeleton)",
    "tome diff [branch]   changed symbols, importers, tests to run",
    "tome position   ultra-compact cursor; tome update [--force] refresh the index after outside changes",
  ].join("\n"),
  edit: [
    "tome edit <ref> [--expect h:x] [--verify]   replace one symbol body (stdin); --verify runs typecheck and rolls back if the edit breaks it",
    "tome insert <ref> < body   add a new symbol after <ref>;  tome delete <ref> [--force]   refused while the symbol is still used",
    "tome replace <path> --old X --new Y   X must occur once",
    "tome refs <name>   uses (code only; --all adds strings/comments);  tome rename <from> <to> [--apply] [--all]",
    "tome batch   JSON ops on stdin: [{op:edit|insert|delete|replace|rename,…}], all-or-nothing",
  ].join("\n"),
  check: "tome check [test|typecheck|check|lint|build] [--budget N]   package.json script, Makefile target, or cargo/go/pytest; PASS or a short FAIL digest with the symbols involved",
  hooks: "tome hooks install|uninstall|print [--shared|--user]   block whole-file Write/Read of big files, nudge failure loops, state learned repo facts at session start (Claude Code; default: .claude/settings.local.json)\nTOME_HOOKS=off, TOME_GUARD=off, TOME_HOOK_WRITE_TOKENS (600), TOME_HOOK_READ_TOKENS (3000)",
  prune: "tome prune [report|apply|restore] [--min N] [--catalog A,B] [--shared|--user]   tools unused in the last N sessions (default 6) that cost a definition every session; apply denies them in settings, restore undoes exactly that. Core tools are never proposed. Needs `tome hooks install` to count usage.",
  profile: "tome profile low|mid|high [--write] [--shared|--user]   effort level, effort cap, output cap; prints the model tier per lane\ntome stats [--json] [--reset] [--goals]   tokens tome delivered (estimates); --goals exports real task goals",
};

export function helpText(topic?: string): string {
  if (topic && TOPICS[topic]) return TOPICS[topic];
  return `topics: ${Object.keys(TOPICS).join(" | ")}   (tome help <topic>)`;
}
