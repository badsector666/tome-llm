/** Native (dependency-free) symbol extractors for the supported languages. The brace languages share one scanner driven by a rule table; Ruby has its own keyword-block engine. JavaScript/TypeScript and Python have dedicated extractors (see ../lang.ts). */

import type { SymbolLoc } from "../../core/types.ts";
import { scanDecls, type Spec } from "./scan.ts";
import { goSpec } from "./go.ts";
import { rustSpec } from "./rust.ts";
import { javaSpec } from "./java.ts";
import { phpSpec } from "./php.ts";
import { cSpec } from "./c.ts";
import { csharpSpec } from "./csharp.ts";
import { kotlinSpec } from "./kotlin.ts";
import { swiftSpec } from "./swift.ts";
import { rubySymbols, rubyMask } from "./ruby.ts";
import { scalaSpec } from "./scala.ts";
import { dartSpec } from "./dart.ts";
import { luaSymbols, luaMask } from "./lua.ts";
import { shellSpec } from "./shell.ts";
import { scanLines, type LSpec } from "./lines.ts";
import { zigSpec, elixirSpec, erlangSpec, haskellSpec, ocamlSpec, juliaSpec } from "./layout.ts";
import { rSpec, perlSpec, sqlSpec, protoSpec, terraformSpec, objcSpec } from "./layout2.ts";
import type { MaskCfg } from "./mask.ts";

export type Native = { id: string; exts: string[]; mask?: MaskCfg; symbols: (path: string, content: string) => SymbolLoc[] };

const brace = (id: string, exts: string[], spec: Spec): Native => ({ id, exts, mask: spec.mask, symbols: (p, c) => scanDecls(p, c, spec) });
const layout = (id: string, exts: string[], spec: LSpec): Native => ({ id, exts, mask: spec.mask, symbols: (p, c) => scanLines(p, c, spec) });

export const NATIVE: Native[] = [
  brace("go", [".go"], goSpec),
  brace("rust", [".rs"], rustSpec),
  brace("java", [".java"], javaSpec),
  brace("php", [".php", ".phtml"], phpSpec),
  brace("c", [".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".hh", ".hxx", ".ipp"], cSpec),
  brace("csharp", [".cs"], csharpSpec),
  brace("kotlin", [".kt", ".kts"], kotlinSpec),
  brace("swift", [".swift"], swiftSpec),
  { id: "ruby", exts: [".rb", ".rake", ".gemspec"], mask: rubyMask, symbols: rubySymbols },
  brace("scala", [".scala", ".sc"], scalaSpec),
  brace("dart", [".dart"], dartSpec),
  { id: "lua", exts: [".lua"], mask: luaMask, symbols: luaSymbols },
  brace("shell", [".sh", ".bash", ".zsh"], shellSpec),
  layout("zig", [".zig"], zigSpec),
  layout("elixir", [".ex", ".exs"], elixirSpec),
  layout("erlang", [".erl", ".hrl"], erlangSpec),
  layout("haskell", [".hs"], haskellSpec),
  layout("ocaml", [".ml", ".mli"], ocamlSpec),
  layout("julia", [".jl"], juliaSpec),
  layout("r", [".R", ".r"], rSpec),
  layout("perl", [".pl", ".pm"], perlSpec),
  layout("sql", [".sql"], sqlSpec),
  layout("proto", [".proto"], protoSpec),
  layout("terraform", [".tf", ".tfvars"], terraformSpec),
  layout("objc", [".m", ".mm"], objcSpec),
];
