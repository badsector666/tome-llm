#!/usr/bin/env bun
/** Tome CLI entry — thin router. */

import { parseArgs } from "./args.ts";
import type { Args } from "./args.ts";
import { cmdStatus, cmdInit, cmdUpdate, cmdPosition, cmdWatch, cmdMcp } from "./commands.ts";
import { cmdFocus, cmdCascade, cmdSlice, cmdDiff } from "./context-commands.ts";
import { cmdTask, cmdEdit, cmdReplace, cmdInsert, cmdDelete } from "./lane-commands.ts";
import { cmdRefs, cmdRename, cmdCheck, cmdBatch } from "./ops-commands.ts";
import { cmdHook, cmdHooks, cmdProfile, cmdStats } from "./guard-commands.ts";
import { helpText } from "./help.ts";
import { cmdAgents } from "./agents-command.ts";
import { cmdPrune } from "./prune-command.ts";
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

const HANDLERS: Record<string, Handler> = {
  status: cmdStatus,
  detect: cmdStatus,
  init: cmdInit,
  update: cmdUpdate,
  position: cmdPosition,
  focus: cmdFocus,
  ctx: cmdFocus,
  cascade: cmdCascade,
  agents: cmdAgents,
  diff: cmdDiff,
  slice: cmdSlice,
  task: cmdTask,
  edit: cmdEdit,
  replace: cmdReplace,
  insert: cmdInsert,
  delete: cmdDelete,
  help: (_r: string, a: Args) => console.log(helpText(a.positional[0])),
  refs: cmdRefs,
  rename: cmdRename,
  check: cmdCheck,
  batch: cmdBatch,
  hook: cmdHook,
  hooks: cmdHooks,
  profile: cmdProfile,
  prune: cmdPrune,
  stats: cmdStats,
  watch: cmdWatch,
  mcp: cmdMcp,
};

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (["help", "--help", "-h"].includes(args.cmd)) return console.log(HELP);
  if (["version", "--version", "-v"].includes(args.cmd)) return console.log(VERSION);

  const run = HANDLERS[args.cmd];
  if (!run) {
    console.error(`Unknown: ${args.cmd}. Run tome help`);
    process.exit(1);
  }
  await run(process.cwd(), args);
}

main().catch((e) => {
  console.error(`tome: ${e?.message ?? e}`);
  if (process.env.TOME_DEBUG) console.error(e?.stack);
  process.exit(1);
});
