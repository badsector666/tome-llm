/** C#: namespaces (transparent), classes/structs/interfaces/enums/records/delegates, methods, properties (as members), constants and `static readonly` fields, enum members. */

import type { Rule, Spec } from "./scan.ts";

const MOD = "(?:(?:public|private|protected|internal|static|abstract|sealed|partial|unsafe|readonly|ref|new|file|virtual|override|async|extern|required|const|volatile)\\s+)*";
const ATTR = "(?:\\[[^\\]]*\\]\\s*)*";
const TYPE = "[\\w.]+(?:<[^()=;]*>)?\\??(?:\\[[,\\s]*\\])*";
const NOT_MEMBER = new Set(["if", "for", "foreach", "while", "switch", "catch", "return", "new", "throw", "else", "using", "lock", "fixed", "base", "this", "get", "set", "add", "remove", "init", "yield", "await"]);
const NAME = "(operator\\s*[^\\w\\s(]+|(?:[A-Za-z_][\\w<>]*\\.)*[A-Za-z_]\\w*)"; // explicit interface implementations are `IFoo<T>.Name`
const member = (re: string): RegExp => new RegExp(`^\\s*${ATTR}${MOD}${re}`);

const rules: Rule[] = [
  { ctx: ["top"], re: /^\s*namespace\b/, make: () => ({ open: "top" }) },
  { ctx: ["top", "type"], re: member("(?:delegate\\s+\\S+\\s+)(\\w+)\\s*(?:<[^>]*>)?\\s*\\("), make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["top", "type"], re: member("(class|struct|interface|enum|record(?:\\s+(?:class|struct))?)\\s+(\\w+)"), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "enum" : "type" }) },
  { ctx: ["type"], re: new RegExp(`^\\s*${ATTR}(${MOD})(?:${TYPE}\\s+)${NAME}\\s*(?:=|;|,)`), make: (m) => (/\bconst\b/.test(m[1]) || (/\bstatic\b/.test(m[1]) && /\breadonly\b/.test(m[1])) ? { name: m[2], kind: "const", declarators: true } : null) },
  { ctx: ["type"], re: member(`(?:${TYPE}\\s+)?${NAME}\\s*(?:<[^>()]*>)?\\s*\\(`), make: (m) => (NOT_MEMBER.has(m[1]) ? null : { name: m[1].split(".").pop(), kind: "fn" }) },
  { ctx: ["type"], re: member(`${TYPE}\\s+${NAME}\\s*(?:\\{|=>)`), make: (m) => (NOT_MEMBER.has(m[1]) ? null : { name: m[1], kind: "fn" }) },
];

export const csharpSpec: Spec = {
  mask: { doubleClose: true, line: ["//"], block: [["/*", "*/"]], quotes: "\"'", multi: ['$@"', '@$"', '@"', '"""'], multiClose: { '$@"': '"', '@$"': '"', '@"': '"' } },
  rules,
  skip: /^\s*(?:#|\[[^\]]*\]\s*$)/,
  cont: /^\s*(?:where|:)\b/,
  join: true,
  ifdef: true,
  enumCtx: "enum",
};
