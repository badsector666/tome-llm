/** Failure-loop detection: deterministic rules over the recent calls of one session. No model, no network. Pure. */

import type { Call } from "./calls.ts";

export type Fired = Record<string, number>;
export type Nudge = { key: string; message: string };

const WINDOW = 30, COOLDOWN = 4, REPEAT_AFTER = 4; // calls of silence after a nudge; extra sightings before the same rule speaks again
const count = <T>(xs: T[], f: (x: T) => boolean) => xs.filter(f).length;

/** Each rule: how many sightings fire it, and the advice. A rule that fired needs REPEAT_AFTER more sightings to fire again. */
export function detect(calls: Call[], fired: Fired): Nudge | null {
  const w = calls.slice(-WINDOW), last = w.at(-1);
  if (!last || (fired._since ?? Infinity) < COOLDOWN) return null; // one voice at a time: _since counts calls since the last nudge
  const rules: { key: string; seen: number; need: number; message: string }[] = [];

  if (!last.ok) {
    rules.push({ key: `same-fail:${last.sig}`, seen: count(w, (c) => !c.ok && c.sig === last.sig && c.err === last.err), need: 3, // same error: a failing check whose error changes is progress, not a loop
      message: `tome: \`${(last.cmd ?? last.file ?? last.tool).slice(0, 80)}\` has now failed repeatedly (${last.err || "no message"}). Re-running it will not change the result: read the error, check the environment or inputs, then try a different command.` });
    rules.push({ key: `same-err:${last.err}`, seen: last.err ? count(w.slice(-12), (c) => !c.ok && c.err === last.err) : 0, need: 4,
      message: `tome: the same error keeps coming back across different attempts (${last.err}). The cause is probably not in the thing you keep changing; step back and look at what that error names.` });
  }
  if (last.ok && last.tool !== "Read")
    rules.push({ key: `same-call:${last.sig}`, seen: count(w.slice(-8), (c) => c.sig === last.sig), need: 5,
      message: `tome: the identical call has run ${count(w.slice(-8), (c) => c.sig === last.sig)} times in a row with no change. Do something different or report what blocks you.` });
  if (last.file && /Edit|Write/.test(last.tool)) {
    const recent = w.slice(-15), edits = count(recent, (c) => c.file === last.file && /Edit|Write/.test(c.tool));
    rules.push({ key: `churn:${last.file}`, seen: recent.some((c) => !c.ok && count(recent, (d) => !d.ok && d.err === c.err) >= 2) ? edits : 0, need: 5, // churn = edits that leave the SAME failure standing
      message: `tome: ${last.file.split("/").pop()} has been edited ${edits} times while the same failure stands. Stop patching: re-run the failing check once, read its first error only, and decide whether to revert and take another route.` });
  }
  for (const r of rules) {
    if (r.seen >= r.need + REPEAT_AFTER * (fired[r.key] ?? 0)) return { key: r.key, message: r.message };
  }
  return null;
}
