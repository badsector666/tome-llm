/** Shell: functions (`name() {` and `function name {`) and `readonly`/`declare -r` constants. */

import type { Rule, Spec } from "./scan.ts";

const rules: Rule[] = [
  { ctx: ["top"], re: /^\s*function\s+([\w.:@-]+)/, make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["top"], re: /^\s*([\w.:@-]+)\s*\(\s*\)/, make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["top"], re: /^\s*(?:readonly|declare\s+-[a-zA-Z]*r[a-zA-Z]*|typeset\s+-[a-zA-Z]*r[a-zA-Z]*)\s+([A-Za-z_]\w*)=/, make: (m) => ({ name: m[1], kind: "const" }) },
];

export const shellSpec: Spec = {
  mask: { line: ["#"], commentAfterSpace: true, quotes: "\"'", heredoc: /(?<!<)<<-?\s*(['"]?)(\w+)\1/ },
  rules,
  join: true,
};
