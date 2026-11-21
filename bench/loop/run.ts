// Same traces through Tome's guard and TokenEconomizer's detector: calls wasted before the first intervention, and false alarms.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { toCall } from "../../src/guard/calls.ts";
import { detect } from "../../src/guard/loop.ts";
const [, , teRepo] = process.argv;
const dir = new URL(".", import.meta.url).pathname;
spawnSync("python3", [dir + "gen.py"], { cwd: dir });
const traces = JSON.parse(readFileSync(dir + "traces.json", "utf8"));
const te = teRepo ? JSON.parse(spawnSync("python3", [dir + "te_side.py", teRepo, dir + "traces.json"], { encoding: "utf8" }).stdout || "{}") : {};
let tomeWaste = 0, teWaste = 0, loops = 0, tomeFP = 0, teFP = 0, teMiss = 0;
console.log("trace".padEnd(34), "tome".padEnd(10), "TokenEconomizer");
for (const t of traces) {
  const calls: any[] = [], fired: Record<string, number> = {};
  let first = 0, hits = 0;
  t.calls.forEach((c: any, i: number) => {
    const call = toCall({ tool_name: c.tool, tool_input: c.args, hook_event_name: c.failed ? "PostToolUseFailure" : "PostToolUse", ...(c.failed ? { error: c.result } : { tool_response: { stdout: c.result } }) })!;
    calls.push(call); fired._since = (fired._since ?? Infinity) + 1;
    const n = detect(calls, fired);
    if (n) { fired[n.key] = (fired[n.key] ?? 0) + 1; fired._since = 0; hits++; first ||= i + 1; }
  });
  const o = te[t.name] ?? { first: null, hits: 0 };
  const show = (f: number | null, h: number) => t.kind === "loop" ? (f ? `+${f - t.loopStart} calls` : "never") : (h ? `${h} FALSE ALARMS` : "silent");
  console.log(t.name.padEnd(34), show(first || null, hits).padEnd(10), show(o.first, o.hits));
  if (t.kind === "loop") { loops++; first ? (tomeWaste += first - t.loopStart) : 0; o.first ? (teWaste += o.first - t.loopStart) : teMiss++; } else { tomeFP += hits; teFP += o.hits; }
}
console.log(`\nloops: ${loops}  tome avg calls wasted before nudge: ${(tomeWaste / loops).toFixed(1)} | TokenEconomizer: ${((teWaste) / Math.max(1, loops - teMiss)).toFixed(1)} (never fired on ${teMiss})`);
console.log(`false alarms on productive traces: tome ${tomeFP} | TokenEconomizer ${teFP}`);
