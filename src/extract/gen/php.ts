/** PHP: functions, classes/interfaces/traits/enums, methods, class constants and enum cases (namespaces are transparent). Same surface as the PHP-Parser oracle. */

import type { Rule, Spec } from "./scan.ts";

const ATTR = "(?:#\\[[^\\]]*\\]\\s*)*";
const MOD = "(?:(?:public|protected|private|static|final|abstract|readonly|var)\\s+)*";
const BODY = ["type", "penum"];

const rules: Rule[] = [
  { ctx: ["top"], re: /^\s*namespace\b/, make: () => ({ open: "top" }) },
  { ctx: ["top", ...BODY], re: new RegExp(`^\\s*${ATTR}(?:(?:abstract|final|readonly)\\s+)*(class|interface|trait|enum)\\s+(\\w+)`), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "penum" : "type" }) },
  { ctx: ["top", ...BODY], re: new RegExp(`^\\s*${ATTR}${MOD}function\\s+&?\\s*(\\w+)\\s*\\(`), make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["top", ...BODY], re: new RegExp(`^\\s*${ATTR}${MOD}const\\s+(?:[\\w?|\\\\]+\\s+)?(\\w+)\\s*=`), make: (m) => ({ name: m[1], kind: "const", declarators: true }) },
  { ctx: ["penum"], re: /^\s*case\s+(\w+)/, make: (m) => ({ name: m[1], kind: "const" }) },
];

export const phpSpec: Spec = {
  mask: { line: ["//", "#"], notComment: ["#["], block: [["/*", "*/"]], quotes: "", multi: ['"', "'"], heredoc: /<<<\s*(['"]?)([A-Za-z_]\w*)\1/ },
  rules,
  join: true,
};
