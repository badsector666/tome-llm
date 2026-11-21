/** Dart: classes/mixins/enums/extensions/typedefs, functions, methods and constructors, `const` values, enum values. */

import type { Rule, Spec } from "./scan.ts";

const MOD = "(?:(?:static|external|factory|abstract|base|final|sealed|interface|const|late|covariant|augment)\\s+)*";
const TYPE = "[\\w.]+(?:<[^()=;]*>)?\\??";
const NOT_MEMBER = new Set(["if", "for", "while", "switch", "catch", "return", "new", "throw", "else", "assert", "super", "this", "await", "yield", "try"]);
const BODY = ["top", "type", "enum"];
const at = (re: string) => new RegExp(`^\\s*(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*${MOD}${re}`);

const rules: Rule[] = [
  { ctx: BODY, re: at("(?:(?:abstract|base|final|sealed|interface|mixin)\\s+)*(class|mixin|enum|extension(?:\\s+type)?)\\s+(\\w+)"), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "enum" : "type" }) },
  { ctx: BODY, re: at("typedef\\s+(\\w+)"), make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["top", "type"], re: at("const\\s+(?:" + TYPE + "\\s+)?(\\w+)\\s*="), make: (m) => ({ name: m[1], kind: "const", declarators: true }) },
  { ctx: ["top", "type", "enum"], re: at(`(?:${TYPE}\\s+)?(?:(?:get|set)\\s+)?([A-Za-z_]\\w*(?:\\.[A-Za-z_]\\w*)?)\\s*(?:<[^>()]*>)?\\s*\\(`), make: (m) => (NOT_MEMBER.has(m[1]) ? null : { name: m[1].split(".").pop(), kind: "fn" }) },
  { ctx: ["top", "type", "enum"], re: at(`(?:${TYPE}\\s+)(?:get|set)\\s+(\\w+)`), make: (m) => ({ name: m[1], kind: "fn" }) },
];

export const dartSpec: Spec = {
  mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: "\"'", multi: ['"""', "'''"] },
  rules,
  skip: /^\s*(?:@[\w.]+(?:\(.*)?|import\b.*|export\b.*|part\b.*|library\b.*)$/,
  cont: /^\s*(?:extends|implements|with|on)\b/,
  join: true,
  enumCtx: "enum",
};
