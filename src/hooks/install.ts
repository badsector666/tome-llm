/** Merge-safe install of the tome hooks into a Claude Code settings file. Only entries carrying our marker are ever touched. */

import { existsSync, readFileSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";
import { writeAtomic } from "../snapshot/fsutil.ts";

export const MARK = "hook pretool";
/** event → [matcher, subcommand]. Every entry carries `hook <sub>` so uninstall can find exactly ours. */
const EVENTS: [string, string | undefined, string][] = [
  ["PreToolUse", "Write|Read", "pretool"],
  ["PostToolUse", "*", "posttool"], // every tool: usage counting needs all of them, the loop rules ignore what they do not understand
  ["PostToolUseFailure", "*", "posttool"],
  ["SessionStart", undefined, "session"],
];
const SELF = fileURLToPath(import.meta.url);
const HERE = dirname(SELF);
// Source tree: the CLI is ../cli/main.ts. Bundled dist: it is the sibling cli.js.
const MAIN = /\.ts$/.test(SELF) ? resolve(HERE, "../cli/main.ts") : (existsSync(join(HERE, "cli.js")) ? join(HERE, "cli.js") : SELF);

export const hookCommand = (sub = "pretool"): string => `${process.execPath} ${JSON.stringify(MAIN)} hook ${sub}`;
export type Scope = "local" | "shared" | "user";
/** local = .claude/settings.local.json (personal, applies to every model); shared = .claude/settings.json (committed); user = ~/.claude/settings.json. */
export const settingsPath = (root: string, scope: Scope = "local") =>
  scope === "user" ? join(process.env.HOME ?? root, ".claude", "settings.json") : join(root, ".claude", scope === "shared" ? "settings.json" : "settings.local.json");

export function readSettings(file: string): Record<string, any> {
  if (!existsSync(file)) return {};
  const j = JSON.parse(readFileSync(file, "utf8"));
  if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("settings file is not a JSON object; not touched");
  return j;
}

const ours = (e: any) => Array.isArray(e?.hooks) && e.hooks.some((h: any) => /\bhook (pretool|posttool|session)\b/.test(String(h?.command)));

/** Remove our entries; add ours when `add`. Everything else in the file is preserved. */
export function mergeHooks(settings: Record<string, any>, add: boolean): Record<string, any> {
  const hooks = { ...(settings.hooks ?? {}) };
  for (const ev of new Set(EVENTS.map((e) => e[0]))) {
    const kept = (Array.isArray(hooks[ev]) ? hooks[ev] : []).filter((e: any) => !ours(e));
    const mine = add ? EVENTS.filter((e) => e[0] === ev).map(([, matcher, sub]) => ({ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command: hookCommand(sub) }] })) : [];
    const next = [...kept, ...mine];
    if (next.length) hooks[ev] = next; else delete hooks[ev];
  }
  const out = { ...settings, hooks };
  if (!Object.keys(hooks).length) delete out.hooks;
  return out;
}

export function installHooks(file: string, add: boolean): string {
  const merged = mergeHooks(readSettings(file), add);
  writeAtomic(file, JSON.stringify(merged, null, 2) + "\n");
  return `${add ? "installed" : "removed"} tome hooks in ${file}`;
}
