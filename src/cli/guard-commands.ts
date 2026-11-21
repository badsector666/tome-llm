/** CLI for enforcement and proof: hooks, hook (internal), profile, stats. */

import { readFileSync, rmSync } from "fs";
import { runPretool } from "../hooks/pretool.ts";
import { runPosttool, runSession } from "../guard/hook.ts";
import { hookCommand, installHooks, settingsPath } from "../hooks/install.ts";
import { profileText, writeProfile } from "../profile/apply.ts";
import { PROFILES } from "../profile/table.ts";
import { readCalls, statsFile } from "../stats/log.ts";

import type { Scope } from "../hooks/install.ts";
import { formatStats, byTool, byLane } from "../stats/report.ts";
import { exportGoals } from "../core/history.ts";
import type { Args } from "./args.ts";

const scopeOf = (a: Args): Scope => (a.has("--user") ? "user" : a.has("--shared") ? "shared" : "local");

export function cmdHook(_root: string, a: Args) {
  const run = { pretool: runPretool, posttool: runPosttool, session: runSession }[a.positional[0] ?? ""];
  if (!run) { console.error("usage: tome hook pretool|posttool|session  (reads the host's JSON on stdin)"); process.exit(1); }
  let input = "";
  try { input = readFileSync(0, "utf8"); } catch { /* no stdin: allow */ }
  process.exit(run(input));
}

export function cmdHooks(root: string, a: Args) {
  const sub = a.positional[0];
  const file = settingsPath(root, scopeOf(a));
  if (sub === "print") return console.log(hookCommand());
  if (sub !== "install" && sub !== "uninstall") { console.error("usage: tome hooks install|uninstall|print [--shared|--user]"); process.exit(1); }
  try { console.log(installHooks(file, sub === "install")); } catch (e: any) { console.error(`tome: ${e.message}`); process.exit(1); }
}

export function cmdProfile(root: string, a: Args) {
  const name = a.positional[0] ?? "";
  const out = a.has("--write") ? writeProfile(root, name, scopeOf(a)) : profileText(name);
  if (!out) { console.error(`usage: tome profile ${Object.keys(PROFILES).join("|")} [--write] [--shared|--user]`); process.exit(1); }
  console.log(out);
}

export function cmdStats(root: string, a: Args) {
  if (a.has("--goals")) { const goals = exportGoals(root); return console.log(a.has("--json") ? JSON.stringify(goals, null, 2) : goals.join("\n")); }
  if (a.has("--reset")) { rmSync(statsFile(root), { force: true }); return console.log("stats cleared"); }
  const calls = readCalls(root);
  console.log(a.has("--json") ? JSON.stringify({ tools: byTool(calls), lanes: byLane(calls) }, null, 2) : formatStats(calls));
}
