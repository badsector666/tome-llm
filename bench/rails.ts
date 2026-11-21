/** Rails cost model: tokens a naive agent spends on an edit (read the whole file, rewrite the whole file) vs the rails path
 *  (tome task + slice + one-symbol body + ack). A SIMULATION of delivered tokens on real symbols of this repo. It does not
 *  measure whether a model succeeds; see docs/ROADMAP.md "Known limitations". Run: bun bench/rails.ts [root] [samples] */

import { readFileSync } from "fs";
import { join } from "path";
import { loadSnapshot } from "../src/snapshot/store.ts";
import { init } from "../src/snapshot/init.ts";
import { runTask } from "../src/lane/task.ts";
import { sliceSymbol } from "../src/core/slice.ts";
import { estimateTokens as tok } from "../src/core/tokens.ts";

const root = process.argv[2] ?? process.cwd();
const samples = Number(process.argv[3] ?? 30);
await init({ root });
const snap = loadSnapshot(root)!;
const picks = Object.entries(snap.symbols).filter(([, s]) => s.kind === "fn" && s.end - s.start >= 4 && s.end - s.start <= 40);
const step = Math.max(1, Math.floor(picks.length / samples));
let naive = { in: 0, out: 0 }, rails = { in: 0, out: 0 }, n = 0;
for (let i = 0; i < picks.length && n < samples; i += step, n++) {
  const [ref, s] = picks[i];
  const file = readFileSync(join(root, s.path), "utf8");
  naive.in += tok(file); naive.out += tok(file); // read whole file, write whole file
  const t = runTask(root, `update ${s.name}`);
  const sl = sliceSymbol(root, ref, 400);
  rails.in += tok(t?.context ?? "") + tok((t?.next ?? []).join("\n")) + sl.used;
  rails.out += tok(file.split("\n").slice(s.start - 1, s.end).join("\n")) + tok(`ok edit ${ref} L1-2→L1-2 +0/-0 h:abcdef12`) * 0 + 20; // new body + the edit call envelope
}
const pct = (a: number, b: number) => (100 - (b / a) * 100).toFixed(0);
console.log(`rails cost model, ${n} single-symbol edits in ${root}`);
console.log(`input  tokens: naive ${naive.in}  rails ${rails.in}  (-${pct(naive.in, rails.in)}%)`);
console.log(`output tokens: naive ${naive.out}  rails ${rails.out}  (-${pct(naive.out, rails.out)}%)`);
