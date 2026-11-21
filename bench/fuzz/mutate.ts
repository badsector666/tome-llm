/** Ways a careless model breaks code: delete or add a bracket, truncate, inject junk, swap bracket kinds, drop a quote. `none` is the control (an identity edit). */

import type { Rng } from "./rng.ts";

export const KINDS = ["none", "dropBracket", "addBracket", "truncate", "junkLine", "swapBracket", "dropQuote", "dropLastLine", "dupLine"] as const;
export type Kind = (typeof KINDS)[number];

const BR = /[(){}\[\]]/g;
const at = (s: string, i: number, rep: string, len = 1) => s.slice(0, i) + rep + s.slice(i + len);

export function mutate(body: string, kind: Kind, r: Rng): string {
  const brackets = [...body.matchAll(BR)].map((m) => m.index!);
  const lines = body.split("\n");
  switch (kind) {
    case "dropBracket": return brackets.length ? at(body, r.pick(brackets), "") : body;
    case "addBracket": return at(body, r.int(body.length + 1), r.pick(["(", ")", "{", "}", "[", "]"]), 0);
    case "truncate": return body.slice(0, Math.max(1, Math.floor(body.length * (0.3 + r.next() * 0.5))));
    case "junkLine": return [...lines.slice(0, 1), r.pick(["@@@", "return return;", "const = ;", "else {", "<<<<<<< HEAD"]), ...lines.slice(1)].join("\n");
    case "swapBracket": return brackets.length ? (() => { const i = r.pick(brackets); return at(body, i, ({ "(": "[", ")": "]", "{": "(", "}": ")", "[": "{", "]": "}" } as any)[body[i]]); })() : body;
    case "dropQuote": { const q = [...body.matchAll(/["'`]/g)].map((m) => m.index!); return q.length ? at(body, r.pick(q), "") : body; }
    case "dropLastLine": return lines.length > 1 ? lines.slice(0, -1).join("\n") : body;
    case "dupLine": return lines.length > 1 ? [...lines, lines[r.int(lines.length)]].join("\n") : body;
    default: return body;
  }
}
