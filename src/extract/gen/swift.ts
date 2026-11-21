/** Swift: classes/structs/enums/protocols/actors (extensions own their members), funcs, inits, typealiases, enum cases. */

import type { Hit, Rule, Spec } from "./scan.ts";

const MOD = "(?:(?:public|private|fileprivate|internal|open|final|indirect|static|class|mutating|nonmutating|override|convenience|required|lazy|dynamic|nonisolated|weak|unowned|distributed)\\s+)*";
const ATTR = "(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*";
const at = (re: string) => new RegExp(`^\\s*${ATTR}${MOD}${re}`);
const BODY = ["top", "type", "enum"];

/** `case a, b(Int), c = 3` → a, b, c */
function cases(rest: string): Hit {
  const names: string[] = [];
  let depth = 0;
  let want = true;
  for (let k = 0; k < rest.length; k++) {
    const ch = rest[k];
    if ("([<".includes(ch)) depth++;
    else if (")]>".includes(ch)) depth--;
    else if (ch === "," && depth === 0) want = true;
    else if (want && depth === 0 && /[A-Za-z_]/.test(ch)) { const n = /^\w+/.exec(rest.slice(k))![0]; names.push(n); want = false; k += n.length - 1; }
  }
  return { names, kind: "const" };
}

const rules: Rule[] = [
  { ctx: BODY, re: at("extension\\s+([\\w.]+)"), make: (m) => ({ open: "type", as: m[1].split(".").pop() }) },
  { ctx: BODY, re: at("(class|struct|enum|protocol|actor)\\s+(\\w+)"), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "enum" : "type" }) },
  { ctx: BODY, re: at("func\\s+(\\w+|[^\\w\\s(<]+)"), make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["type", "enum"], re: at("(init|deinit)\\b[?!]?\\s*[(<{]"), make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: BODY, re: at("typealias\\s+(\\w+)"), make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["enum"], re: at("case\\s+(.+)"), make: (m) => cases(m[1].replace(/\/\/.*$/, "")) },
];

export const swiftSpec: Spec = {
  mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: "\"", multi: ['"""'] },
  rules,
  skip: /^\s*(?:@[\w.]+(?:\([^()]*\))?\s*|@[\w.]+\([^)]*|#\w+.*)$/, // attribute-only lines (incl. multi-line args); `@A(x) public class` stays a declaration
  cont: /^\s*where\b/,
  join: true,
};
