/**
 * Aggregate a matrix JSON into gap tables. Gap = distance from the oracle's ideal (lower is better):
 *   GAP = mean( 1-extractor recall, 1-hit@3, 1-symbol-in-context@400, 1-end-line accuracy )
 */
import fs from "fs";
const file = process.argv[2];
if (!file) { console.error("usage: node bench/oracle/report.mjs <results.json>"); process.exit(1); }
const data = JSON.parse(fs.readFileSync(file, "utf8"));
const pct = (x) => (x * 100).toFixed(1).padStart(5) + "%";
const f1 = (x) => x.toFixed(1);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const rate = (rows, fn) => mean(rows.map((r) => (fn(r) ? 1 : 0)));

export function summarize(c) {
  const focus = (budget, style) => c.rows.filter((r) => r.mode === "focus" && r.budget === budget && (!style || r.style === style));
  const e = c.extractor;
  const f400 = focus(400), f800 = focus(800);
  const casc = c.rows.filter((r) => r.mode === "cascade");
  const mrr = (rows) => mean(rows.map((r) => (r.rank ? 1 / r.rank : 0)));
  const s = {
    cell: c.cell,
    recall: e.found / e.total, startOk: e.found ? e.startOk / e.found : 0, endOk: e.found ? e.endOk / e.found : 0,
    extras: e.extras, nested: e.nested, bogus: e.bogus, collisions: e.collisions, kinds: e.kinds,
    hit1: rate(f400, (r) => r.rank === 1), hit3: rate(f400, (r) => r.rank && r.rank <= 3), hit5: rate(f400, (r) => r.rank && r.rank <= 5), mrr: mrr(f400),
    hit3_terse: rate(focus(400, "terse"), (r) => r.rank && r.rank <= 3), hit3_conv: rate(focus(400, "conv"), (r) => r.rank && r.rank <= 3),
    sym400: rate(f400, (r) => r.symbol), sym400_terse: rate(focus(400, "terse"), (r) => r.symbol), sym400_conv: rate(focus(400, "conv"), (r) => r.symbol),
    sym800: rate(f800, (r) => r.symbol), kept400: rate(f400, (r) => r.kept),
    casc800: rate(casc, (r) => r.symbol), cascBody: rate(casc, (r) => r.body), cascDup: mean(casc.map((r) => r.dupBlocks || 0)), cascUsed: mean(casc.map((r) => r.used)),
    used400: mean(f400.map((r) => r.used)), proxy400: mean(f400.map((r) => r.proxy)),
    perf: c.perf,
  };
  s.gap = (1 - s.recall + (1 - s.hit3) + (1 - s.sym400) + (1 - s.endOk)) / 4;
  return s;
}
export const sums = data.cells.map(summarize);

if (process.argv[1].endsWith("report.mjs")) {
  console.log(`# ${file}\n`);
  console.log("cell      files syms | recall  start   end  bogus nested | hit@1  hit@3  hit@5   MRR | sym@400 sym@800 casc@800 | GAP");
  for (const s of sums) {
    const c = data.cells.find((x) => x.cell === s.cell);
    console.log(`${s.cell.padEnd(9)} ${String(c.files).padStart(4)} ${String(c.symbols).padStart(4)} | ${pct(s.recall)} ${pct(s.startOk)} ${pct(s.endOk)} ${String(s.bogus).padStart(5)} ${String(s.nested).padStart(5)} | ${pct(s.hit1)} ${pct(s.hit3)} ${pct(s.hit5)} ${s.mrr.toFixed(3)} | ${pct(s.sym400)} ${pct(s.sym800)} ${pct(s.casc800)} | ${(s.gap * 100).toFixed(1)}`);
  }
  console.log("\nextractor recall by kind (found/total):");
  for (const s of sums) console.log(" ", s.cell.padEnd(8), Object.entries(s.kinds).map(([k, v]) => `${k} ${v.found}/${v.total}`).join("  "));
  console.log("\nstyle sensitivity @400 (terse vs conversational query): hit@3, symbol-in-context");
  for (const s of sums) console.log(" ", s.cell.padEnd(8), `hit@3 ${pct(s.hit3_terse)} → ${pct(s.hit3_conv)}   sym ${pct(s.sym400_terse)} → ${pct(s.sym400_conv)}`);
  console.log("\ncascade vs focus @800 (symbol-in-context), cascade duplicate file-blocks/query, tokens used:");
  for (const s of sums) console.log(" ", s.cell.padEnd(8), `focus ${pct(s.sym800)}  cascade ${pct(s.casc800)}  bodies ${pct(s.cascBody)}  dups ${s.cascDup.toFixed(2)}  cascUsed ${s.cascUsed.toFixed(0)}`);
  console.log("\ntoken estimator calibration (focus@400): reported used vs neutral proxy of delivered context");
  for (const s of sums) console.log(" ", s.cell.padEnd(8), `reported ${s.used400.toFixed(0)}  proxy ${s.proxy400.toFixed(0)}  proxy/reported ${(s.proxy400 / s.used400).toFixed(2)}`);
  console.log("\nperf (median of 3): init ms, no-change update ms, focus ms, snapshot KB");
  for (const s of sums) console.log(" ", s.cell.padEnd(8), `${s.perf.initMs.toFixed(0)}  ${s.perf.updateMs.toFixed(0)}  ${s.perf.focusMs.toFixed(1)}  ${(s.perf.snapBytes / 1024).toFixed(0)}`);
  console.log("\nBOGUS index entries (name is not a declaration anywhere in the AST):");
  for (const c of data.cells) console.log(" ", c.cell.padEnd(8), c.extractor.bogus, "→", c.extractor.extraTop.slice(0, 8).map(([n, k]) => `${n}×${k}`).join(" "));
}
