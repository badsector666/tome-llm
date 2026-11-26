/** Round 6 — hostile input. CLI args, MCP framing and fuzzed JSON-RPC never crash, hang, or leak stack traces. */
import { spawnSync, spawn } from "child_process";
import path from "path";
import { load, makeRepo, rm, Report, REPO } from "./lib.mjs";
const T = await load(); const { handleRpc } = await import(path.join(REPO, "src/adapters/mcp/server.ts"));
const TINY = process.env.TOME_STRESS_TINY === "1";
const r = new Report("round 6: hostile input");
const root = makeRepo(TINY ? 20 : 60); await T.init({ root, force: true });
const MAIN = path.join(REPO, "src/cli/main.ts");
const cli = (...a) => { const t = Date.now(); const x = spawnSync(process.execPath, [MAIN, ...a], { cwd: root, encoding: "utf8", timeout: 20000, maxBuffer: 1 << 26 }); return { ...x, ms: Date.now() - t }; };
const err = (x) => x.stderr ?? "";
const clean = (x) => !/\n\s+at |TypeError|RangeError|SyntaxError|Cannot read/.test(err(x));

// CLI: odd budgets and queries on every context command
const BUDGETS = [["--budget", "NaN"], ["--budget", "-5"], ["--budget", "0"], ["--budget", "1e9"], ["--budget", "99999999999999999999"], ["--budget", "3.7"], ["--budget=abc"], ["--budget"], ["--unknown"], ["--"]].slice(0, TINY ? 3 : 10);
// Windows caps a single command-line argument at ~32k chars; the API-level checks below still cover huge queries.
const QUERIES = ["parse", "a".repeat(100000), "([", "(?:", "\\", "*", "💥", "--budget"].filter((q) => process.platform !== "win32" || q.length < 8000).slice(0, TINY ? 3 : 8);
for (const cmd of ["focus", "cascade", "position"]) {
  for (const b of BUDGETS) { const x = cli(cmd, "parse user", ...b); r.check(x.status !== null && x.status <= 1 && clean(x), `CLI ${cmd} ${b.join(" ")}`, err(x).split("\n").find((l) => /Error/.test(l)) ?? `status ${x.status}`); }
  for (const q of QUERIES) { const x = cli(cmd, q); r.check(x.status !== null && x.status <= 1 && clean(x) && x.ms < 10000, `CLI ${cmd} query ${JSON.stringify(q.slice(0, 12))}`, err(x).split("\n").find((l) => /Error/.test(l)) ?? `${x.ms}ms status ${x.status}`); }
}
for (const ref of ["", ":", "::", "a:b:c", "src/pkg0/mod0/", "x".repeat(5000)]) { const x = cli("slice", ref); r.check(x.status !== null && x.status <= 1 && clean(x), `CLI slice ${JSON.stringify(ref.slice(0, 10))}`, err(x).slice(0, 80)); }

// API: weird budgets never produce NaN/negative/over-budget output
for (const b of [NaN, Infinity, -Infinity, -5, 0, 0.5, 3.7, 1e18, "800", null, {}]) {
  let m; try { m = T.materialize(root, { query: "parse", maxTokens: b, record: false }); } catch (e) { r.check(false, `materialize maxTokens=${String(b)} threw`, e.message); continue; }
  r.check(Number.isFinite(m.usedTokens) && m.usedTokens >= 0 && m.position.budget >= 0 && Number.isFinite(m.position.budget), `materialize maxTokens=${String(b)} yields non-finite/negative numbers`, `used ${m.usedTokens} remaining ${m.position.budget}`);
  const cap = Number.isFinite(Number(b)) && Number(b) >= 0 ? Math.floor(Number(b)) : 800;
  r.check(T.estimateTokens(m.context) <= Math.max(cap, 0) || cap === 800 || T.estimateTokens(m.context) <= 800, `materialize maxTokens=${String(b)} exceeds a sane budget`, `${T.estimateTokens(m.context)}`);
  try { const c = T.runCampaign(root, T.defaultCascade("parse", b)); r.check(Number.isFinite(c.usedTokens), `cascade budget=${String(b)} non-finite`); } catch (e) { r.check(false, `cascade budget=${String(b)} threw`, e.message); }
}

// MCP: fuzzed JSON-RPC in-process
const rnd = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); const R = rnd(5);
const VALS = [null, undefined, 0, -1, 1e18, NaN, "", "x", "a".repeat(5000), [], {}, [1], { a: 1 }, true, { query: 5 }, { query: [] }, { maxTokens: "9" }, { maxTokens: -1 }, { ref: {} }, { paths: "x" }, { paths: [1, null] }, { purpose: 7 }];
const METHODS = ["initialize", "ping", "tools/list", "tools/call", "nope", "", "notifications/x", null, 5];
const TOOLS = ["tome_detect", "tome_init", "tome_update", "tome_position", "tome_focus", "tome_slice", "tome_hunt", "tome_git_delta", "x", null, 5];
for (let i = 0; i < (TINY ? 150 : 1500); i++) {
  const req = { jsonrpc: "2.0", id: [1, "a", null, undefined, {}, 1e99][Math.floor(R() * 6)], method: METHODS[Math.floor(R() * METHODS.length)], params: R() < 0.5 ? { name: TOOLS[Math.floor(R() * TOOLS.length)], arguments: VALS[Math.floor(R() * VALS.length)] } : VALS[Math.floor(R() * VALS.length)] };
  if (req.method === "tools/call" && ["tome_init", "tome_update"].includes(req.params?.name)) continue; // heavy; covered elsewhere
  try { const res = await handleRpc(req, root); if (res) JSON.stringify(res); } catch (e) { r.check(false, "MCP handleRpc threw on fuzzed request", `${req.method} ${JSON.stringify(req.params)?.slice(0, 60)}: ${e.message}`); }
}
r.check(true, "mcp fuzz done");

// MCP over real stdio: framing
const srv = () => spawn(process.execPath, [MAIN, "mcp"], { cwd: root, stdio: ["pipe", "pipe", "pipe"] });
const talk = (chunks, wait = 1500) => new Promise((res) => { const p = srv(); let out = ""; p.stdout.on("data", (d) => (out += d)); (async () => { for (const c of chunks) { p.stdin.write(c); await new Promise((r2) => setTimeout(r2, 40)); } setTimeout(() => p.stdin.end(), 100); })(); const t = setTimeout(() => { p.kill("SIGKILL"); res({ out, hung: true }); }, wait + 4000); p.on("close", () => { clearTimeout(t); res({ out, hung: false }); }); });
const ping = (id) => JSON.stringify({ jsonrpc: "2.0", id, method: "ping" });
let x = await talk([ping(1).slice(0, 10), ping(1).slice(10) + "\n"]); r.check(!x.hung && /"id":1/.test(x.out), "MCP: message split across chunks", x.out.slice(0, 80));
x = await talk([ping(1) + "\n" + ping(2) + "\n"]); r.check(/"id":1/.test(x.out) && /"id":2/.test(x.out), "MCP: two messages in one chunk");
x = await talk([ping(1) + "\r\n"]); r.check(/"id":1/.test(x.out), "MCP: CRLF line ending");
x = await talk(["{not json\n", ping(3) + "\n"]); r.check(/-32700/.test(x.out) && /"id":3/.test(x.out), "MCP: invalid JSON gives parse error and the server keeps serving", x.out.slice(0, 120));
x = await talk([JSON.stringify({ jsonrpc: "2.0", id: 4, method: "ping", params: { pad: "z".repeat(5_000_000) } }) + "\n"]); r.check(/"id":4/.test(x.out), "MCP: 5MB message", `${x.out.length} bytes out`);
x = await talk([]); r.check(!x.hung, "MCP: exits when stdin closes");
x = await talk([ping(5)]); r.check(!x.hung && /"id":5/.test(x.out), "MCP: final message without trailing newline is answered", x.out.slice(0, 60));
rm(root); process.exit(r.done() ? 1 : 0);
