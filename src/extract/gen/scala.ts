/** Scala 2 / brace-style Scala 3: classes/traits/objects/enums, defs, type aliases, enum cases. (Indentation-only Scala 3 bodies are not scanned.) */

import type { Rule, Spec } from "./scan.ts";

const MOD = "(?:(?:private|protected|final|sealed|abstract|implicit|case|lazy|override|open|inline|transparent|opaque|infix|erased)(?:\\[[^\\]]*\\])?\\s+)*";
const at = (re: string) => new RegExp(`^\\s*(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*${MOD}${re}`);
const BODY = ["top", "type", "enum"];

const rules: Rule[] = [
  { ctx: BODY, re: at("(class|trait|object|enum)\\s+(\\w+)"), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "enum" : "type" }) },
  { ctx: BODY, re: at("def\\s+(\\w+|[^\\w\\s(\\[:]+)"), make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: BODY, re: at("type\\s+(\\w+)"), make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["enum"], re: /^\s*case\s+(\w+(?:\s*,\s*\w+)*)\s*(?:[(\[]|$|extends)/, make: (m) => ({ names: m[1].split(",").map((s) => s.trim()), kind: "const" }) },
];

export const scalaSpec: Spec = {
  mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: "\"'", multi: ['"""'], charLit: true },
  rules,
  skip: /^\s*(?:@[\w.]+(?:\(.*)?|import\b.*|package\b.*|\w+\s*(?::[^=]*)?=>)\s*$/, // `self =>` self-types stand alone
  cont: /^\s*(?:extends|with)\b/,
  join: true,
};
