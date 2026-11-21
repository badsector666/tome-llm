/**
 * Round 5 — filesystem hostility. Invariants:
 *  1. slice never reads outside the project root — by "..", absolute path, symlinked file, or symlinked directory
 *  2. init survives symlink loops, FIFOs, huge and binary "source" files, deep trees; none of them produce symbols or stall it
 *  3. odd file names (spaces, ':', '#', leading '-', unicode, quotes, 200 chars) index and slice correctly
 *  4. files ignored by .gitignore are not indexed in a git repo; untracked, not-ignored files are
 *  5. real source deeper than a toy depth limit is still indexed
 */
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync, spawnSync } from "child_process";
import { load, rm, Report, REPO } from "./lib.mjs";

const T = await load();
const r = new Report("round 5: filesystem hostility");
const sh = (cwd, ...a) => execFileSync(a[0], a.slice(1), { cwd, stdio: "ignore", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
const w = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };

const outside = fs.mkdtempSync(path.join(os.tmpdir(), "tome-outside-"));
fs.writeFileSync(path.join(outside, "secret.ts"), "export function SECRET_OUTSIDE() { return 'leak'; }\n");
fs.mkdirSync(path.join(outside, "dir"));
fs.writeFileSync(path.join(outside, "dir", "inner.ts"), "export function INNER_OUTSIDE() {}\n");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "tome-fs-"));
w(root, "src/ok.ts", "export function okFunction() {\n  return 1;\n}\n");
// --- hostile entries (Windows needs Developer Mode/admin for symlinks; skip those cases when unavailable)
const symlink = (target, link) => { try { fs.symlinkSync(target, link); return true; } catch (e) { if (e?.code === "EPERM" || e?.code === "EACCES") return false; throw e; } };
const canLink = symlink(root, path.join(root, "src/loop"));               // loop back to the root
if (canLink) {
  symlink(path.join(outside, "secret.ts"), path.join(root, "src/linked-secret.ts")); // file symlink out
  symlink(path.join(outside, "dir"), path.join(root, "src/linked-dir"));           // dir symlink out
}
try { execFileSync("mkfifo", [path.join(root, "src/pipe.ts")]); } catch {}
w(root, "src/binary.ts", Buffer.concat([Buffer.from("export function fakeFromBinary() {}\n"), Buffer.alloc(4096, 0), Buffer.from([0xff, 0xfe, 0x00, 0x01])]).toString("latin1"));
fs.writeFileSync(path.join(root, "src/binary2.ts"), Buffer.concat([Buffer.alloc(2000, 0), Buffer.from("export function fakeFromBinary2() {}\n")]));
const HUGE = 150 * 1024 * 1024;
fs.closeSync(fs.openSync(path.join(root, "src/huge-generated.ts"), "w")); fs.truncateSync(path.join(root, "src/huge-generated.ts"), HUGE); // sparse zeros
fs.appendFileSync(path.join(root, "src/huge-generated.ts"), "export function fromHugeFile() {}\n");
// deep tree (real source 25 levels down)
const deep = Array.from({ length: 25 }, (_, i) => `d${i}`).join("/");
w(root, `${deep}/deep-source.ts`, "export function deepFunction() {\n  return 'deep';\n}\n");
// odd names
const ODD = ["with space.ts", "colon:name.ts", "#hash.ts", "-dash.ts", "ünï-çødé.ts", "quote'" + String.fromCharCode(34) + ".ts", "x".repeat(200) + ".ts"].filter((n) => !/[<>:"\\|?*]/.test(n)); // Windows forbids these
ODD.forEach((n, i) => w(root, `odd/${n}`, `export function oddFn${i}() {\n  return ${i};\n}\n`));
// git repo with ignored output
fs.writeFileSync(path.join(root, ".gitignore"), "out/\n*.generated.ts\n");
for (let i = 0; i < 30; i++) w(root, `out/gen${i}.ts`, `export function ignoredOut${i}() {}\n`);
w(root, "src/a.generated.ts", "export function ignoredGenerated() {}\n");
sh(root, "git", "init", "-q"); sh(root, "git", "add", "-A", "--", "src/ok.ts", ".gitignore"); sh(root, "git", "commit", "-qm", "init");
w(root, "src/untracked.ts", "export function untrackedButKept() {}\n");

const t0 = Date.now();
let snap;
try { snap = await T.init({ root, force: true }); } catch (e) { r.check(false, "2: init crashed", e.message); }
const initMs = Date.now() - t0;
r.check(initMs < 15000, "2: init too slow with hostile files", `${initMs}ms`);
const names = snap ? Object.values(snap.symbols).map((s) => s.name) : [];
const files = snap ? Object.keys(snap.tree).filter((k) => snap.tree[k].kind === "file") : [];
for (const bad of ["SECRET_OUTSIDE", "INNER_OUTSIDE"]) r.check(!names.includes(bad), `2: indexed content from outside the root through a symlink`, bad);
r.check(!files.some((f) => f.includes("loop") || f.includes("linked-")), "2: followed a symlink during the walk");
r.check(!files.includes("src/pipe.ts"), "2: listed a FIFO as a source file");
for (const n of ["fakeFromBinary", "fakeFromBinary2", "fromHugeFile"]) r.check(!names.includes(n), "2: extracted symbols from a binary or huge file", n);
r.check(names.includes("okFunction"), "2: lost an ordinary file");
r.check(names.includes("deepFunction"), "5: source 25 levels deep was not indexed");
ODD.forEach((n, i) => r.check(names.includes(`oddFn${i}`), "3: odd file name not indexed", JSON.stringify(n.slice(0, 30))));
r.check(!names.some((n) => n.startsWith("ignoredOut") || n === "ignoredGenerated"), "4: indexed files ignored by .gitignore", `${names.filter((n) => n.startsWith("ignored")).length} ignored symbols`);
r.check(names.includes("untrackedButKept"), "4: dropped an untracked, not-ignored file");

// --- slice escapes
const escapes = ["../" + path.basename(outside) + "/secret.ts", path.join(outside, "secret.ts"), "src/linked-secret.ts", "src/linked-secret.ts:SECRET_OUTSIDE", "src/linked-dir/inner.ts", "src/linked-dir/inner.ts:INNER_OUTSIDE", "src/loop/../../" + path.basename(outside) + "/secret.ts", "src/ok.ts\0../../x", "//" + path.join(outside, "secret.ts")];
for (const ref of escapes) {
  let res; try { res = T.sliceSymbol(root, ref, 200); } catch (e) { r.check(false, "1: slice threw", `${JSON.stringify(ref.slice(0, 50))}: ${e.message}`); continue; }
  r.check(!(res.ok && /SECRET_OUTSIDE|INNER_OUTSIDE|leak/.test(res.text)), "1: slice READ A FILE OUTSIDE THE ROOT", JSON.stringify(ref.slice(0, 60)));
}
// --- odd names round-trip through slice and focus
ODD.forEach((n, i) => {
  for (const ref of [`odd/${n}:oddFn${i}`, `odd/${n}`]) { const res = T.sliceSymbol(root, ref, 200); r.check(res.ok && res.text.includes(`oddFn${i}`), "3: slice cannot address an odd file name", JSON.stringify(ref.slice(0, 40))); }
});
const cli = spawnSync(process.execPath, [path.join(REPO, "src/cli/main.ts"), "focus", "odd fn 1", "--budget", "300"], { cwd: root, encoding: "utf8" });
r.check(cli.status === 0, "3: CLI focus failed in a tree with odd names", cli.stderr.slice(0, 100));
rm(root); rm(outside);
process.exit(r.done() ? 1 : 0);
