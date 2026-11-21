/**
 * Round 4 — concurrency and corruption. Invariants:
 *  A. concurrent update/focus/mutation never crash, never expose a half-written snapshot, and converge to a fresh build
 *  B. concurrent history writers never corrupt or wipe history
 *  C. kill -9 at any moment never leaves a snapshot that detect() calls corrupt, and leaks no temp files after the next save
 *  D. files vanishing/changing mid-build do not crash the build or get recorded as empty files
 *  E. any malformed artifact (wrong shape, truncated, conflict markers) gives a clean error or a rebuild, never a stack trace
 */
import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { load, makeRepo, node, rm, Report, REPO } from "./lib.mjs";

const T = await load();
const r = new Report("round 4: concurrency & corruption");
const tmpFiles = (root) => (fs.existsSync(root + "/.tome") ? fs.readdirSync(root + "/.tome").filter((f) => f.endsWith(".tmp")) : []);

// ---- A. concurrent update / focus / mutation
{
  const root = makeRepo(600);
  await T.init({ root, force: true });
  const workers = [];
  for (let w = 0; w < 6; w++) workers.push(node(`for (let i = 0; i < 6; i++) { await T.update({ root: ${JSON.stringify(root)} }); }`));
  for (let w = 0; w < 4; w++) workers.push(node(`for (let i = 0; i < 12; i++) { const m = T.materialize(${JSON.stringify(root)}, { query: "parse user", maxTokens: 400 }); if (!m) throw new Error("snapshot unavailable mid-run"); }`));
  workers.push(node(`import fs from "fs"; const files = Object.keys(T.loadSnapshot(${JSON.stringify(root)}).tree).filter(k => k.endsWith(".ts")); for (let i = 0; i < 80; i++) { const f = ${JSON.stringify(root)} + "/" + files[(i * 13) % files.length]; if (i % 7 === 0) fs.rmSync(f, { force: true }); else fs.appendFileSync(f, "export const m" + i + " = " + i + ";\\n"); }`.replace("import fs from \"fs\"; ", "")).then((x) => x));
  const results = await Promise.all(workers);
  results.forEach((x, i) => r.check(x.status === 0, `A: worker ${i} crashed`, (x.stderr.split("\n").find((l) => /Error/.test(l)) ?? x.stderr.slice(0, 120)).trim()));
  r.check(!!T.loadSnapshot(root), "A: snapshot unreadable after the storm");
  r.check(tmpFiles(root).length === 0, "A: temp files leaked", `${tmpFiles(root).length}`);
  await T.update({ root });
  const incremental = T.loadSnapshot(root).hash;
  const fresh = (await T.init({ root, force: true })).hash;
  r.check(incremental === fresh, "A: converged snapshot differs from a fresh build");
  rm(root);
}

// ---- B. concurrent history writers
{
  const root = makeRepo(60);
  await T.init({ root, force: true });
  const out = await Promise.all(Array.from({ length: 8 }, (_, w) => node(`for (let i = 0; i < 25; i++) T.materialize(${JSON.stringify(root)}, { query: "parse w${w} i" + i, maxTokens: 200 });`)));
  out.forEach((x, i) => r.check(x.status === 0, `B: writer ${i} crashed`, x.stderr.slice(0, 120)));
  const hf = root + "/.tome/history.json";
  let ok = true, n = 0;
  try { n = JSON.parse(fs.readFileSync(hf, "utf8")).length; } catch { ok = false; }
  r.check(ok, "B: history.json is not valid JSON after concurrent writers");
  r.check(n >= 6 && n <= 12, "B: history lost or overgrown (expected the most recent 6–12 of 200 writes)", `${n} entries`);
  // reader-vs-writer race: readers must never see a wiped history while writers run
  const reader = node(`let wiped = 0, seen = 0; const end = Date.now() + 2500; while (Date.now() < end) { const h = T.loadHistory(${JSON.stringify(root)}); if (h.length) seen++; else if (seen) wiped++; } console.log(JSON.stringify({ wiped, seen }));`);
  const writers = Array.from({ length: 4 }, () => node(`const end = Date.now() + 2300; while (Date.now() < end) T.materialize(${JSON.stringify(root)}, { query: "parse user", maxTokens: 200 });`));
  const [rd] = await Promise.all([reader, ...writers]);
  const { wiped } = JSON.parse(rd.stdout.trim().split("\n").pop() || '{"wiped":-1}');
  r.check(wiped === 0, "B: a reader saw an empty history while writers were active (torn read)", `${wiped} torn reads`);
  rm(root);
}

// ---- C. kill -9 during init
{
  const root = makeRepo(2500);
  let corrupt = 0, maxTmp = 0;
  for (let i = 0; i < 12; i++) {
    await node(`await T.init({ root: ${JSON.stringify(root)}, force: true });`, { killAfterMs: 150 + i * 90 });
    const d = T.detect(root);
    if (!d.ready && /Corrupt/i.test(d.message)) corrupt++;
    maxTmp = Math.max(maxTmp, tmpFiles(root).length);
  }
  r.check(corrupt === 0, "C: kill -9 left a snapshot that detect() calls corrupt", `${corrupt}/12`);
  const ok = await node(`await T.init({ root: ${JSON.stringify(root)}, force: true }); console.log("ok");`);
  r.check(ok.status === 0, "C: init after kills failed", ok.stderr.slice(0, 120));
  r.check(tmpFiles(root).length === 0, "C: temp files from killed writers were never cleaned up", `${tmpFiles(root).length} left (max ${maxTmp} during)`);
  rm(root);
}

// ---- D. files vanishing / changing / unreadable mid-build
{
  const root = makeRepo(1500);
  const churn = node(`import fs from "fs"; const root = ${JSON.stringify(root)}; const all = []; (function w(d){ for (const e of fs.readdirSync(d,{withFileTypes:true})) e.isDirectory()? w(d+"/"+e.name) : all.push(d+"/"+e.name); })(root + "/src"); for (let i = 0; i < all.length; i += 3) { try { fs.rmSync(all[i]); } catch {} }`.replace("import fs from \"fs\"; ", "const fs = await import(\"fs\"); ").replace("fs.readdirSync", "fs.default.readdirSync").replace("fs.rmSync", "fs.default.rmSync"));
  const builds = await Promise.all([node(`await T.init({ root: ${JSON.stringify(root)}, force: true });`), churn, node(`await T.update({ root: ${JSON.stringify(root)} });`)]);
  builds.forEach((x, i) => r.check(x.status === 0, `D: process ${i} crashed during churn`, (x.stderr.split("\n").find((l) => /Error/.test(l)) ?? "").trim()));
  await T.update({ root });
  const snap = T.loadSnapshot(root);
  const emptyFiles = Object.values(snap.tree).filter((n) => n.kind === "file" && n.size > 0 && !Object.values(snap.symbols).some((s) => s.path === n.path)).length;
  r.check(emptyFiles === 0, "D: files that exist with content were recorded with no symbols (read error treated as empty)", `${emptyFiles}`);
  for (const p of Object.keys(snap.tree)) r.check(snap.tree[p].kind === "dir" || fs.existsSync(path.join(root, p)), "D: snapshot lists a file that no longer exists", p);
  rm(root);
}

// ---- E. malformed artifacts through the real CLI
{
  const root = makeRepo(40);
  await T.init({ root, force: true });
  const good = fs.readFileSync(root + "/.tome/snapshot.json", "utf8");
  const SNAP = { empty: "", "truncated": good.slice(0, good.length >> 1), "null": "null", "array": "[]", "empty object": "{}", "wrong types": '{"tree":5,"symbols":[],"imports":null,"hash":7}', "conflict markers": "<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> x\n", "binary": "\u0000\u0001\u0002".repeat(1000) };
  const HIST = { empty: "", "truncated": "[{\"ts\":1", "object": "{}", "nulls": "[null,1,\"x\"]", "bad focus": '[{"ts":1,"snapshotHash":"h","focus":5}]', "bad focus items": '[{"ts":1,"snapshotHash":"h","focus":[1,null,{}]}]' };
  const cli = (...a) => spawnSync(process.execPath, [path.join(REPO, "src/cli/main.ts"), ...a], { cwd: root, encoding: "utf8" });
  const clean = (x) => !/\n\s+at |SyntaxError|TypeError|Cannot read/.test(x.stderr);
  for (const [name, content] of Object.entries(SNAP)) {
    fs.writeFileSync(root + "/.tome/snapshot.json", content);
    for (const cmd of [["status"], ["focus", "parse"], ["cascade", "parse"], ["position"], ["slice", "src/pkg0/mod0/x.ts:a"]]) {
      const x = cli(...cmd);
      r.check(clean(x) && x.status !== null && x.status <= 1, `E: snapshot "${name}" → \`${cmd.join(" ")}\` leaks a stack trace or crashes`, (x.stderr.split("\n").find((l) => /Error/.test(l)) ?? "").trim());
    }
    r.check(cli("update").status === 0 && !!T.loadSnapshot(root), `E: update does not recover from snapshot "${name}"`);
    fs.writeFileSync(root + "/.tome/snapshot.json", good);
  }
  for (const [name, content] of Object.entries(HIST)) {
    fs.writeFileSync(root + "/.tome/history.json", content);
    for (const cmd of [["focus", "parse"], ["cascade", "parse"], ["position"]]) {
      const x = cli(...cmd);
      r.check(clean(x) && x.status === 0, `E: history "${name}" → \`${cmd.join(" ")}\` fails`, (x.stderr.split("\n").find((l) => /Error/.test(l)) ?? "").trim());
    }
  }
  rm(root);
}
process.exit(r.done() ? 1 : 0);
