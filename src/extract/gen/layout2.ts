/** Layout-scanner specs: R, Perl, SQL, protobuf, Terraform, Objective-C. */

import type { LSpec } from "./lines.ts";

/** `- (void)application:(UIApplication *)a didFinish:(id)b` → `application:didFinish:` */
const selector = (line: string): string => {
  const rest = line.replace(/^\s*[-+]\s*\([^)]*\)\s*/, "");
  const parts = [...rest.matchAll(/(\w+)\s*:/g)].map((p) => p[1]);
  return parts.length ? parts.map((p) => p + ":").join("") : (/^\w+/.exec(rest)?.[0] ?? "");
};
const C_LIKE = { line: ["//"], block: [["/*", "*/"]] as [string, string][], quotes: "\"'" };

export const rSpec: LSpec = {
  mask: { line: ["#"], quotes: "\"'" },
  rules: [
    { re: /^\s*([A-Za-z_.][\w.]*)\s*(?:<-|=)\s*function\b/, kind: "fn" },
    { re: /^\s*set(?:Ref)?Class\(\s*["']([\w.]+)["']/, kind: "class" },
    { re: /^\s*setGeneric\(\s*["']([\w.]+)["']/, kind: "fn" },
  ],
};
export const perlSpec: LSpec = {
  mask: { line: ["#"], lineBlock: ["=", "=cut"], quotes: "\"'" },
  rules: [
    { re: /^\s*package\s+([\w:]+)/, kind: "class", scope: true },
    { re: /^\s*sub\s+(\w+)/, kind: "fn" },
    { re: /^\s*use\s+constant\s+(\w+)/, kind: "const" },
  ],
};
export const sqlSpec: LSpec = {
  mask: { line: ["--"], block: [["/*", "*/"]], quotes: "'\"", multi: ["$$"] },
  rules: [
    { re: /^\s*create\s+(?:or\s+replace\s+)?(?:definer\s*=\s*\S+\s+)?(?:temp(?:orary)?\s+|unique\s+|materialized\s+)?(?:function|procedure)\s+(?:if\s+not\s+exists\s+)?["`[]?([\w.]+)/i, kind: "fn", until: /;\s*$|^\s*\/\s*$/ },
    { re: /^\s*create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+|unlogged\s+|materialized\s+)?(?:table|view|type|schema)\s+(?:if\s+not\s+exists\s+)?["`[]?([\w.]+)/i, kind: "class", until: /;\s*$/ },
    { re: /^\s*create\s+(?:unique\s+)?(?:index|trigger|sequence|extension)\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?["`[]?([\w.]+)/i, kind: "type", until: /;\s*$/ },
  ],
};
export const protoSpec: LSpec = {
  mask: C_LIKE,
  rules: [
    { re: /^\s*(?:message|enum|service|extend)\s+([\w.]+)/, kind: "class" },
    { re: /^\s*rpc\s+(\w+)/, kind: "fn" },
    { re: /^\s*([A-Z][A-Z0-9_]*)\s*=\s*-?\d+/, kind: "const", within: "class" },
  ],
};
export const terraformSpec: LSpec = {
  mask: { line: ["#", "//"], block: [["/*", "*/"]], quotes: "'" , multi: [] },
  rules: [
    { re: /^\s*(?:resource|data)\s+"([\w-]+)"\s+"([\w-]+)"/, kind: "class", name: 2, owner: 1 },
    { re: /^\s*(?:module|provider)\s+"([\w-]+)"/, kind: "class" },
    { re: /^\s*(?:variable|output)\s+"([\w-]+)"/, kind: "const" },
  ],
};
export const objcSpec: LSpec = {
  mask: C_LIKE,
  rules: [
    { re: /^\s*@(?:interface|implementation|protocol)\s+(\w+)/, kind: "class", until: /^\s*@end\b/ },
    { re: /^\s*[-+]\s*\([^)]*\)\s*(\w+)/, kind: "fn", within: "class", fmt: (_m, _line, rest) => selector(rest) },
  ],
};
