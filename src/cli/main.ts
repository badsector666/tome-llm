#!/usr/bin/env bun
/** Tome CLI entry — thin router. */

import { parseArgs } from "./args.ts";
import type { Args } from "./args.ts";
import { helpText } from "./help.ts";
import { VERSION } from "../version.ts";

const HELP = `tome ${VERSION} — minimal LLM codebase position
Commands: status | init | update | position
  focus [q] [--budget N] [--json] [--receipt]
  cascade [purpose] [--budget N] [--json]
  diff [ref] [--budget N] [--json]   changed symbols + bodies + importers + tests (working tree vs HEAD, or vs merge-base of ref)
  task "<goal>" [--budget N] [--json]   lane + context + exact next calls (start here)
  insert <ref> < code | delete <ref> [--force] | help <topic>   add / remove a symbol; rarely used commands
  edit path:symbol [--expect h:xxxx] [--verify] < body   replace one symbol body (stdin); replace path --old X --new Y   unique-string replace
  refs <name> | rename <from> <to> [--apply] | check [test|typecheck|check|lint|build] | batch (JSON ops on stdin)
  hooks install|uninstall|print [--user]   block whole-file Write/Read in Claude Code (merge-safe)
  prune [report|apply|restore] [--min N]   idle tools (unused for N sessions) → permissions.deny, reversible
  profile low|mid|high [--write] [--user]   thinking/output caps + model tier per lane
  stats [--json] [--reset]   tokens tome delivered, per tool and lane
  slice path[:symbol] [--budget N] | watch | mcp
Flags: --force (init, update)  --human (init, update, watch)  --agents (init)
  agents [--check] [--print] [--only agents|llms]   create/refresh AGENTS.md + llms.txt (only the managed block changes)`;

type Handler = (root: string, args: Args) => unknown;

type Loader = () => Promise<Handler>;

const HANDLERS: Record<string, Loader> = {
  status: async () => (await import("./commands.ts")).cmdStatus,
  detect: async () => (await import("./commands.ts")).cmdStatus,
  init: async () => (await import("./commands.ts")).cmdInit,
  update: async () => (await import("./commands.ts")).cmdUpdate,
  position: async () => (await import("./commands.ts")).cmdPosition,
  focus: async () => (await import("./context-commands.ts")).cmdFocus,
  ctx: async () => (await import("./context-commands.ts")).cmdFocus,
  cascade: async () => (await import("./context-commands.ts")).cmdCascade,
  agents: async () => (await import("./agents-command.ts")).cmdAgents,
  diff: async () => (await import("./context-commands.ts")).cmdDiff,
  slice: async () => (await import("./context-commands.ts")).cmdSlice,
  task: async () => (await import("./lane-commands.ts")).cmdTask,
  edit: async () => (await import("./lane-commands.ts")).cmdEdit,
  replace: async () => (await import("./lane-commands.ts")).cmdReplace,
  insert: async () => (await import("./lane-commands.ts")).cmdInsert,
  delete: async () => (await import("./lane-commands.ts")).cmdDelete,
  help: async () => (_r: string, a: Args) => console.log(helpText(a.positional[0])),
  refs: async () => (await import("./ops-commands.ts")).cmdRefs,
  rename: async () => (await import("./ops-commands.ts")).cmdRename,
  check: async () => (await import("./ops-commands.ts")).cmdCheck,
  batch: async () => (await import("./ops-commands.ts")).cmdBatch,
  hook: async () => (await import("./guard-commands.ts")).cmdHook,
  hooks: async () => (await import("./guard-commands.ts")).cmdHooks,
  profile: async () => (await import("./guard-commands.ts")).cmdProfile,
  prune: async () => (await import("./prune-command.ts")).cmdPrune,
  stats: async () => (await import("./guard-commands.ts")).cmdStats,
  watch: async () => (await import("./commands.ts")).cmdWatch,
  mcp: async () => (await import("./commands.ts")).cmdMcp,
};

export async function run(argv: string[], root: string = process.cwd()): Promise<void> {
  const args = parseArgs(argv);
  if (["help", "--help", "-h"].includes(args.cmd)) return console.log(HELP);
  if (["version", "--version", "-v"].includes(args.cmd)) return console.log(VERSION);

  const load = HANDLERS[args.cmd];
  if (!load) {
    console.error(`Unknown: ${args.cmd}. Run tome help`);
    process.exit(1);
  }
  const handler = await load();
  await handler(root, args);
}

if (import.meta.main) {
  run(process.argv.slice(2)).catch((e) => {
    console.error(`tome: ${e?.message ?? e}`);
    if (process.env.TOME_DEBUG) console.error(e?.stack);
    process.exit(1);
  });
}
