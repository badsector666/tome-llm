/** `tome agents`: create or refresh AGENTS.md and llms.txt (managed block only). */

import { writeGuides } from "../agents/write.ts";
import type { Args } from "./args.ts";

export function cmdAgents(root: string, a: Args) {
  const only = a.value("--only");
  const results = writeGuides(root, {
    agents: only !== "llms",
    llms: only !== "agents",
    check: a.has("--check"),
    print: a.has("--print"),
  });
  for (const r of results) {
    if (r.text !== undefined) console.log(`--- ${r.file} (${r.action}) ---\n${r.text}`);
    else console.log(`${r.file}: ${a.has("--check") && r.action !== "unchanged" ? "out of date (" + r.action + ")" : r.action}`);
    if (r.warning) console.error(`warning: ${r.file}: ${r.warning}`);
  }
  if (a.has("--check") && results.some((r) => r.action !== "unchanged" && r.action !== "skipped")) process.exit(1);
}
