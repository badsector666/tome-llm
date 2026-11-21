/** Rust: fns, structs/enums/unions/traits/aliases/consts (modules are transparent), impl and trait methods owned by their type. Same surface as the syn oracle. */

import type { Rule, Spec } from "./scan.ts";

const VIS = "(?:pub(?:\\([^)]*\\))?\\s+)?";
const FN = new RegExp(`^\\s*${VIS}(?:default\\s+)?(?:const\\s+)?(?:async\\s+)?(?:unsafe\\s+)?(?:extern(?:\\s+"[^"]*")?\\s+)?fn\\s+(\\w+)`);

/** Type name of an `impl` header: `impl<T: A<B>> Trait for &'a Foo<T> {` → Foo; tuples, arrays and slices have no owner. */
function implOwner(rest: string): string | null {
  let s = rest.trim();
  if (s.startsWith("<")) {
    let depth = 0;
    let k = 0;
    for (; k < s.length; k++) {
      if (s[k] === "<") depth++;
      else if (s[k] === ">" && s[k - 1] !== "-" && --depth === 0) break;
    }
    s = s.slice(k + 1).trim();
  }
  s = s.replace(/\{.*$/, "").replace(/\bwhere\b.*$/, "");
  const parts = s.split(/\s+for\s+/);
  const ty = parts[parts.length - 1].trim().replace(/^&\s*(?:'\w+\s+)?(?:mut\s+)?/, "").replace(/^(?:dyn|impl)\s+/, "");
  const m = /^(?:[\w]+::)*([A-Za-z_]\w*)/.exec(ty);
  return m ? m[1] : null;
}

const rules: Rule[] = [
  { ctx: ["top", "impl", "trait"], re: FN, make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["top"], re: new RegExp(`^\\s*${VIS}(struct|enum|union)\\s+(\\w+)`), make: (m) => ({ name: m[2], kind: "class" }) },
  { ctx: ["top"], re: new RegExp(`^\\s*${VIS}(?:unsafe\\s+)?(?:auto\\s+)?trait\\s+(\\w+)`), make: (m) => ({ name: m[1], kind: "class", open: "trait" }) },
  { ctx: ["top"], re: /^\s*(?:unsafe\s+)?impl\b/, make: (m, line) => { const t = implOwner(line.slice(m[0].length)); return t ? { open: "impl", as: t } : null; } },
  { ctx: ["top"], re: new RegExp(`^\\s*${VIS}mod\\s+(\\w+)`), make: () => ({ open: "top" }) },
  { ctx: ["top"], re: new RegExp(`^\\s*${VIS}type\\s+(\\w+)`), make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["top"], re: new RegExp(`^\\s*${VIS}(?:const|static(?:\\s+mut)?)\\s+(\\w+)\\s*:`), make: (m) => ({ name: m[1], kind: "const" }) },
];

export const rustSpec: Spec = {
  mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: "'", charLit: true, multi: ['br##"', 'br#"', 'br"', 'r##"', 'r#"', 'r"', '"'], multiClose: { 'r"': '"', 'br"': '"', 'r##"': '"##', 'r#"': '"#', 'br##"': '"##', 'br#"': '"#' } },
  rules,
  cont: /^\s*where\b/,
};
