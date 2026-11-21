/** Kotlin: classes/interfaces/objects/enums (companions are transparent), functions (extension receivers dropped), typealiases, `const val`, enum entries. */

import type { Rule, Spec } from "./scan.ts";

const MOD = "(?:(?:public|private|protected|internal|abstract|final|open|sealed|data|inner|inline|value|override|operator|infix|suspend|tailrec|external|lateinit|const|expect|actual|fun(?=\\s+interface)|annotation|enum)\\s+)*";
const ANN = "(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*";
const at = (re: string) => new RegExp(`^\\s*${ANN}${MOD}${re}`);

const rules: Rule[] = [
  { ctx: ["top", "type", "enum"], re: at("companion\\s+object(?:\\s+(\\w+))?"), make: (m) => ({ open: "type", as: m[1] ? undefined : "", name: m[1] ?? undefined, kind: m[1] ? "class" : undefined }) },
  { ctx: ["top", "type", "enum"], re: new RegExp(`^\\s*${ANN}((?:(?:public|private|protected|internal|abstract|final|open|sealed|data|inner|value|annotation|enum|fun|expect|actual|external)\\s+)*)(class|interface|object)\\s+(\\w+)`), make: (m) => ({ name: m[3], kind: "class", open: /\benum\b/.test(m[1]) ? "enum" : "type" }) },
  { ctx: ["top", "type", "enum"], re: at("fun\\s+(?:<[^>]*>\\s+)?(?:[\\w.<>?, ]+\\.)?`?(\\w+)`?\\s*\\("), make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["top", "type", "enum"], re: at("typealias\\s+(\\w+)"), make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["top", "type", "enum"], re: new RegExp(`^\\s*${ANN}(?:(?:public|private|protected|internal)\\s+)*const\\s+val\\s+(\\w+)`), make: (m) => ({ name: m[1], kind: "const" }) },
];

export const kotlinSpec: Spec = {
  mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: "\"'", multi: ['"""'] },
  rules,
  skip: /^\s*(?:@[\w.:]+(?:\([^()]*\))?\s*|@[\w.:]+\([^)]*|(?:import|package)\b.*)$/,
  cont: /^\s*(?:where|:)\b/,
  join: true,
  enumCtx: "enum",
};
