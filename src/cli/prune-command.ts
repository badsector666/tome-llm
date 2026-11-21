/** `tome prune`: report idle tools; `apply` writes them to permissions.deny (reversible); `restore` takes back only what apply added. */

import { join } from "path";
import { readFileSync } from "fs";
import { getTomeDir } from "../snapshot/paths.ts";
import { writeAtomic } from "../snapshot/fsutil.ts";
import { readSettings, settingsPath } from "../hooks/install.ts";
import { loadUsage } from "../guard/hook.ts";
import { proposals } from "../guard/usage.ts";
import { applyDeny, restoreDeny } from "../guard/prune.ts";
import type { Scope } from "../hooks/install.ts";
import type { Args } from "./args.ts";

const scopeOf = (a: Args): Scope => (a.has("--user") ? "user" : a.has("--shared") ? "shared" : "local");
const record = (root: string) => join(getTomeDir(root), "guard", "pruned.json");
const say = (m: string) => console.log(m);

export function cmdPrune(root: string, a: Args) {
  const sub = a.positional[0] ?? "report";
  const file = settingsPath(root, scopeOf(a));
  try {
    if (sub === "restore") {
      let tools: string[] = [];
      try { tools = JSON.parse(readFileSync(record(root), "utf8")).tools ?? []; } catch { /* nothing applied */ }
      if (!tools.length) return say("tome: nothing to restore (prune apply has not run here)");
      writeAtomic(file, JSON.stringify(restoreDeny(readSettings(file), tools), null, 2) + "\n");
      writeAtomic(record(root), JSON.stringify({ tools: [] }));
      return say(`restored ${tools.length} tool${tools.length > 1 ? "s" : ""} in ${file}: ${tools.join(", ")}`);
    }
    if (sub !== "report" && sub !== "apply") { console.error("usage: tome prune [report|apply|restore] [--min N] [--catalog A,B] [--shared|--user]"); process.exit(1); }
    const usage = loadUsage(root), min = a.num("--min", 6);
    const extra = (a.value("--catalog") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const props = proposals(usage, extra, min);
    if (!usage.sessions.length) return say("tome: no tool usage recorded yet. Run `tome hooks install`; usage builds up session by session.");
    if (usage.sessions.length < min) return say(`tome: ${usage.sessions.length} of ${min} sessions recorded; too early to say which tools are idle.`);
    if (!props.length) return say(`tome: no idle tools after ${usage.sessions.length} sessions.`);
    if (sub === "report") return say([`idle tools (each costs its definition in every session):`, ...props.map((p) => `  ${p.tool}  ${p.reason}`), "`tome prune apply` denies them; `tome prune restore` undoes it."].join("\n"));
    const { settings, added } = applyDeny(readSettings(file), props.map((p) => p.tool));
    if (!added.length) return say("tome: every idle tool is already denied.");
    writeAtomic(file, JSON.stringify(settings, null, 2) + "\n");
    writeAtomic(record(root), JSON.stringify({ tools: added }));
    say(`denied ${added.length} idle tool${added.length > 1 ? "s" : ""} in ${file}: ${added.join(", ")}`);
  } catch (e: any) { console.error(`tome: ${e.message}`); process.exit(1); }
}
