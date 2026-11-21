/** Go: top-level funcs, methods (owner = receiver type), types, interface methods, const specs. Same API surface as the go/ast oracle. */

import type { Rule, Spec } from "./scan.ts";

const IDENTS = (s: string) => s.split(",").map((x) => x.trim()).filter((x) => /^[A-Za-z_]\w*$/.test(x));
const GROUP_ITEM = "(?:[A-Za-z_]\\w*)";

const rules: Rule[] = [
  { ctx: ["top"], re: /^\s*func\s*\(\s*(?:\w+\s+)?\*?\s*(\w+)(?:\s*\[[^\]]*\])?\s*\)\s*(\w+)/, make: (m) => ({ name: m[2], kind: "method", owner: m[1] }) },
  { ctx: ["top"], re: /^\s*func\s+(\w+)/, make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["top"], re: /^\s*(type|const|var)\s*\(\s*$/, make: (m) => ({ open: `g:${m[1]}`, paren: true }) },
  { ctx: ["top", "g:type"], re: /^\s*(?:type\s+)?(\w+)(?:\s*\[[^\]]*\])?\s+interface\b/, make: (m) => ({ name: m[1], kind: "class", open: "iface" }) },
  { ctx: ["top", "g:type"], re: /^\s*(?:type\s+)?(\w+)(?:\s*\[[^\]]*\])?\s+struct\b/, make: (m) => ({ name: m[1], kind: "class" }) },
  { ctx: ["top"], re: /^\s*type\s+(\w+)/, make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["g:type"], re: /^\s*(\w+)\s*(?:=\s*)?\S/, make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["top"], re: /^\s*const\s+(\w+(?:\s*,\s*\w+)*)\b/, make: (m) => ({ names: IDENTS(m[1]), kind: "const" }) },
  { ctx: ["g:const"], re: new RegExp(`^\\s*(${GROUP_ITEM}(?:\\s*,\\s*${GROUP_ITEM})*)\\s*(?:[\\w.*[\\]]+\\s*)?(?:=.*)?$`), make: (m) => ({ names: IDENTS(m[1]), kind: "const" }) },
  { ctx: ["iface"], re: /^\s*([A-Za-z_]\w*)\s*\(/, make: (m) => ({ name: m[1], kind: "method" }) },
];

export const goSpec: Spec = {
  mask: { line: ["//"], block: [["/*", "*/"]], quotes: "\"'", multi: ["`"] },
  rules,
};
