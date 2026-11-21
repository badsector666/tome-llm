/** Round 1 — budget pressure. Invariant: the delivered context never exceeds the budget, by the tool's own estimator. */
import { load, selfCopy, rm, Report, QUICK } from "./lib.mjs";

const T = await load();
const root = selfCopy();
await T.init({ root, force: true });
const r = new Report("round 1: budget pressure");

const QUERIES = QUICK ? ["", "rank", "pack context", "🙂 unicode ünïcode"] : ["", "rank", "how does the budget trimming keep relevant symbols", "handle rpc", "x", "the of and", "pack context", "slice symbol", "cascade pin bodies", "git delta parse", "🙂 unicode ünïcode", "a".repeat(300)];
const BUDGETS = QUICK ? [1, 5, 20, 100, 400] : [1, 2, 3, 5, 8, 10, 15, 20, 30, 50, 75, 100, 150, 200, 400, 800];
const actual = (s) => T.estimateTokens(s);

for (const budget of BUDGETS) {
  for (const q of QUERIES) {
    let m;
    try { m = T.materialize(root, { query: q, maxTokens: budget, record: false }); } catch (e) { r.check(false, "focus threw", `budget ${budget} q=${JSON.stringify(q.slice(0, 20))}: ${e.message}`); continue; }
    r.check(m.usedTokens <= budget, "focus: REPORTED used exceeds budget", `budget ${budget} used ${m.usedTokens}`);
    r.check(actual(m.context) <= budget, "focus: ACTUAL context tokens exceed budget", `budget ${budget} actual ${actual(m.context)} reported ${m.usedTokens} q=${JSON.stringify(q.slice(0, 18))}`);
    r.check(Math.abs(actual(m.context) - m.usedTokens) <= 2, "focus: reported used differs from actual", `budget ${budget} actual ${actual(m.context)} reported ${m.usedTokens}`);
    r.check(m.position.budget >= 0, "focus: negative remaining budget in position", `${m.position.budget}`);
    let c;
    try { c = T.runCampaign(root, T.defaultCascade(q || "x", budget)); } catch (e) { r.check(false, "cascade threw", `budget ${budget}: ${e.message}`); continue; }
    r.check(c.usedTokens <= budget, "cascade: REPORTED used exceeds budget", `budget ${budget} used ${c.usedTokens}`);
    r.check(actual(c.context) <= budget, "cascade: ACTUAL context tokens exceed budget", `budget ${budget} actual ${actual(c.context)} reported ${c.usedTokens}`);
  }
}
rm(root);
process.exit(r.done() ? 1 : 0);
