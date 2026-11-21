/** Java: classes/interfaces/enums/records/annotation types (nested ones qualified), methods, constructors, `static final` fields and enum constants. Same surface as the javac oracle. */

import type { Rule, Spec } from "./scan.ts";

const MOD = "(?:(?:public|protected|private|abstract|static|final|sealed|non-sealed|strictfp|native|synchronized|default|transient|volatile)\\s+)*";
const ANN = "(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*";
const GEN = "(?:<.*?>\\s+)?";
const TYPE = "[\\w.$]+(?:<[^()=;]*>)?(?:\\s*\\[\\s*\\])*";
const NOT_METHOD = new Set(["if", "for", "while", "switch", "catch", "return", "new", "throw", "else", "synchronized", "super", "this", "try"]);
const body = (kw: string) => (kw === "enum" ? "enum" : kw.endsWith("interface") ? "iface" : "type");

const rules: Rule[] = [
  { ctx: ["top", "type", "iface", "enum"], re: new RegExp(`^\\s*${ANN}${MOD}(class|interface|enum|record|@interface)\\s+(\\w+)`), make: (m) => ({ name: m[2], kind: "class", open: body(m[1]) }) },
  { ctx: ["type", "iface", "enum"], re: new RegExp(`^\\s*${ANN}${MOD}${GEN}(?:${TYPE}\\s+)?([A-Za-z_$][\\w$]*)\\s*\\(`), make: (m) => (NOT_METHOD.has(m[1]) ? null : { name: m[1], kind: "fn" }) },
  {
    ctx: ["type", "iface", "enum"],
    re: new RegExp(`^\\s*${ANN}(${MOD})${GEN}${TYPE}\\s+([A-Za-z_$][\\w$]*)(?=\\s*(?:=|;|,|\\[|$))`),
    make: (m) => ((/\bstatic\b/.test(m[1]) && /\bfinal\b/.test(m[1])) || false ? { name: m[2], kind: "const", declarators: true } : null),
  },
];
const ifaceField: Rule = {
  ctx: ["iface"],
  re: new RegExp(`^\\s*${ANN}${MOD}${GEN}${TYPE}\\s+([A-Za-z_$][\\w$]*)(?=\\s*(?:=|;|,|\\[|$))`),
  make: (m) => ({ name: m[1], kind: "const", declarators: true }),
};

export const javaSpec: Spec = {
  mask: { line: ["//"], block: [["/*", "*/"]], quotes: "\"'", multi: ['"""'] },
  rules: [rules[0], rules[1], rules[2], ifaceField],
  skip: /^\s*@(?!interface\b)[\w.]+(?:\([^()]*\))?\s*$|^\s*@(?!interface\b)[\w.]+\([^)]*$/,
  cont: /^\s*(?:throws|implements|extends|permits)\b/,
  join: true,
  enumCtx: "enum",
};

