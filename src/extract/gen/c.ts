/** C and C++: functions and methods (definitions and prototypes), classes/structs/unions/enums, enumerators, typedefs/aliases, constants and macros. Namespaces and `extern "C"` are transparent. */

import type { Hit, Rule, Spec } from "./scan.ts";

const SCOPE = ["top", "type"];
const NOT_FN = new Set(["if", "for", "while", "switch", "return", "else", "do", "case", "sizeof", "typedef", "using", "namespace", "goto", "throw", "new", "delete", "catch", "try", "defined", "static_assert", "co_return", "co_await", "template"]);
const TPL = "(?:template\\s*<.*?>\\s*)?(?:(?:static|extern|const|volatile|inline)\\s+)*";
const STRIP = /__attribute__\s*\(\(.*?\)\)|\[\[.*?\]\]|alignas\s*\([^)]*\)|__declspec\s*\([^)]*\)/g;

/** Tag of a class-like head: `struct __attribute__((packed)) Foo : Base {` → Foo. */
const lastIdent = (s: string): string | null => {
  const t = s.replace(STRIP, " ").replace(/<.*$/, "").replace(/::/g, "\u0001").split(/[:{]/)[0].replace(/\u0001/g, "::").trim().split(/\s+/).map((x) => x.split("::").pop()!).filter((x) => x !== "final" && /^[A-Za-z_]\w*$/.test(x));
  return t.length ? t[t.length - 1] : null;
};

function fnHit(m: RegExpExecArray, ctx: string): Hit | null {
  const head = m[1].replace(STRIP, " ").trim().split(/\s+/);
  const raw = head[head.length - 1].replace(/^[*&]+/, "");
  if (!raw || NOT_FN.has(head[0]) || NOT_FN.has(raw) || !/^[A-Za-z_~][\w:~]*$|^operator/.test(raw)) return null;
  const tokens = head.filter((t) => !/^(?:static|inline|extern|virtual|constexpr|explicit|friend|const|volatile|noexcept|override|final|__inline|__inline__|unsigned|signed)$/.test(t));
  const named = raw.includes("::") || raw.startsWith("~") || raw.startsWith("operator");
  if (tokens.length < 2 && !named && ctx !== "type") return null; // `FOO(x);` is a macro call, not a declaration
  if (head.length > 1 && /^(?:operator|\*|&)$/.test(head[head.length - 2])) return null;
  const parts = raw.split("::");
  const name = parts.pop()!;
  return { name, kind: "fn", owner: parts.length ? parts.join(".") : undefined };
}

const FN_HEAD = new RegExp(`^\\s*${TPL}([A-Za-z_~](?:operator\\s*[^\\w\\s(]+|[^(){};=#])*?)\\s*\\(`);

const rules: Rule[] = [
  { ctx: SCOPE, re: /^\s*#\s*define\s+([A-Za-z_]\w*)(\()?/, make: (m) => ({ name: m[1], kind: m[2] ? "fn" : "const" }) },
  { ctx: SCOPE, re: /^\s*(?:inline\s+)?namespace\b/, make: () => ({ open: "top", needBody: true }) },
  { ctx: SCOPE, re: /^\s*extern\s+"\s*"\s*\{?/, make: () => ({ open: "top" }) },
  { ctx: SCOPE, re: new RegExp(`^\\s*${TPL}(?:typedef\\s+)?enum\\s+(class|struct)?\\s*([^{;(]*)(?=\\s*(?:\\{|:(?!:)|$))`), make: (m) => {
    const name = lastIdent(m[2]);
    return { name: name ?? undefined, kind: name ? "class" : undefined, open: "enum", as: m[1] && name ? undefined : "", needBody: true, tail: /typedef/.test(m[0]) };
  } },
  { ctx: SCOPE, re: new RegExp(`^\\s*${TPL}(typedef\\s+)?(class|struct|union)\\s+([^{;(]*)(?=\\s*(?:\\{|:(?!:)|$))`), make: (m) => {
    const name = lastIdent(m[3]);
    return { name: name ?? undefined, kind: name ? "class" : undefined, open: "type", as: name ? undefined : "", needBody: true, tail: !!m[1] };
  } },
  { ctx: SCOPE, re: /^\s*using\s+([A-Za-z_]\w*)\s*=/, make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: SCOPE, re: /^\s*typedef\b(?!\s+(?:struct|union|enum|class)\b[^;]*\{)/, make: (_m, line) => {
    const fp = /\(\s*\*+\s*([A-Za-z_]\w*)\s*\)/.exec(line) ?? /([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*;?\s*$/.exec(line);
    return fp ? { name: fp[1], kind: "type" } : null;
  } },
  { ctx: ["top"], re: FN_HEAD, make: (m) => fnHit(m, "top") },
  { ctx: ["type"], re: FN_HEAD, make: (m) => fnHit(m, "type") },
  { ctx: SCOPE, re: /^\s*(?:static\s+)?(?:constexpr|const)\s+[\w:<>*&\s]+?\b([A-Za-z_]\w*)\s*(?:=|\{)/, make: (m) => ({ name: m[1], kind: "const", declarators: true }) },
];

export const cSpec: Spec = {
  mask: { line: ["//"], block: [["/*", "*/"]], quotes: "\"'" },
  rules,
  blank: STRIP,
  skip: /^\s*(?:#\s*(?!define\b)\w*|(?:public|private|protected|signals|slots)\s*:\s*$|template\s*<.*>\s*$|(?:__attribute__\s*\(\(.*\)\)|\[\[.*\]\])\s*$)/,
  join: true,
  ifdef: true,
  enumCtx: "enum",
};
