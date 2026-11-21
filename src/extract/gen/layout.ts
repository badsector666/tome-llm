/** Layout-scanner specs: Zig, Elixir, Erlang, Haskell, OCaml, Julia. */

import type { LSpec } from "./lines.ts";

const C_LIKE = { line: ["//"], block: [["/*", "*/"]] as [string, string][], quotes: "\"'" };

export const zigSpec: LSpec = {
  mask: { line: ["//"], quotes: "\"'", multi: [] },
  rules: [
    { re: /^\s*(?:pub\s+)?(?:(?:inline|export|noinline)\s+|extern(?:\s+"[^"]*")?\s+)*fn\s+(\w+)/, kind: "fn" },
    { re: /^\s*(?:pub\s+)?const\s+(\w+)\s*=\s*(?:packed\s+|extern\s+)?(?:struct|enum|union|opaque)\b/, kind: "class" },
    { re: /^\s*(?:pub\s+)?const\s+(\w+)\s*=\s*error\b/, kind: "type" },
    { re: /^\s*(?:pub\s+)?const\s+([A-Z][A-Z0-9_]*)\s*[:=]/, kind: "const" },
  ],
};
export const elixirSpec: LSpec = {
  mask: { line: ["#"], quotes: "\"'", multi: ['"""', "'''"] },
  rules: [
    { re: /^\s*defmodule\s+([\w.]+)/, kind: "class" },
    { re: /^\s*(?:defp?|defmacrop?|defguardp?|defdelegate)\s+([a-z_]\w*[?!]?)/, kind: "fn", dedupe: true },
    { re: /^\s*@(?:type|typep|opaque)\s+(\w+)/, kind: "type" },
  ],
};
export const erlangSpec: LSpec = {
  mask: { line: ["%"], quotes: "\"'" },
  rules: [
    { re: /^-record\(\s*(\w+)/, kind: "class" },
    { re: /^-(?:type|opaque)\s+(\w+)/, kind: "type" },
    { re: /^-define\(\s*(\w+)/, kind: "const" },
    { re: /^([a-z]\w*)\s*\(/, kind: "fn", dedupe: true },
  ],
};
export const haskellSpec: LSpec = {
  mask: { line: ["--"], block: [["{-", "-}"]], nest: true, quotes: "\"" },
  rules: [
    { re: /^(?:data|newtype|class)\s+(?:\(.*?\)\s*=>\s*|[A-Z]\w*\s+(?=.*=>)\S+\s*=>\s*)?([A-Z]\w*)/, kind: "class" },
    { re: /^type\s+(?:family\s+)?([A-Z]\w*)/, kind: "type" },
    { re: /^module\s+([\w.]+)/, kind: "class" },
    { re: /^([a-z_][\w']*)\s*::/, kind: "fn", dedupe: true },
    { re: /^(?!(?:data|type|newtype|class|instance|import|module|infix[lr]?|default|deriving|foreign|where|let|in|if|then|else|case|of|do)\b)([a-z_][\w']*)\b/, kind: "fn", dedupe: true }, // col-0 lowercase line = a definition clause
  ],
};
export const ocamlSpec: LSpec = {
  mask: { line: [], block: [["(*", "*)"]], nest: true, quotes: "\"" },
  rules: [
    { re: /^\s*module\s+(?:type\s+)?([A-Z]\w*)/, kind: "class", shallow: true },
    { re: /^\s*type\s+(?:nonrec\s+)?(?:(?:'\w+|\([^)]*\))\s+)?(\w+)/, kind: "type", shallow: true },
    { re: /^\s*(?:let|and)\s+(?:rec\s+)?(?:inline\s+)?([a-z_]\w*)/, kind: "fn", dedupe: true, shallow: true },
    { re: /^\s*(?:val|external)\s+(\w+)/, kind: "fn", shallow: true },
    { re: /^\s*exception\s+(\w+)/, kind: "type", shallow: true },
  ],
};
export const juliaSpec: LSpec = {
  mask: { line: ["#"], block: [["#=", "=#"]], nest: true, quotes: "\"'", multi: ['"""'], charLit: true },
  rules: [
    { re: /^\s*(?:mutable\s+)?struct\s+(\w+)/, kind: "class" },
    { re: /^\s*(?:abstract|primitive)\s+type\s+(\w+)/, kind: "class" },
    { re: /^\s*(?:bare)?module\s+(\w+)/, kind: "class", scope: true },
    { re: /^\s*(?:@\w+\s+)*function\s+(?:[\w.]+\.)?([\w!]+)/, kind: "fn" },
    { re: /^\s*macro\s+(\w+)/, kind: "fn" },
    { re: /^(?:@\w+\s+)*(?:[\w]+\.)*(?!(?:include|using|import|export|return|if|for|while|begin|let|try|end)\b)([A-Za-z_][\w!]*)(?:\{[^}]*\})?\((?:[^)]*\)\s*(?:::\S+\s*)?(?:where\s+.*)?=(?!=)|[^)]*$)/, kind: "fn" },
    { re: /^\s*(?:export\s+)?const\s+(\w+)/, kind: "const" },
  ],
};
