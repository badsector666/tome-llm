# Languages

Tome extracts symbols (functions, classes, methods, types, constants), their exact line ranges, and import edges with **zero dependencies and no external tools**. Extractors are graded against independent parsers; the original 12 languages have real corpora, the 16 added in 1.6.0 have offline fixtures (see [BENCHMARK.md](./BENCHMARK.md)).

## Supported

| Language | Extensions | Symbols | Import edges |
|---|---|---|---|
| JavaScript / TypeScript | `.js .jsx .mjs .cjs .ts .tsx` | functions, classes (`Class.method`), consts, types, interfaces, enums | `import`, `require`, dynamic `import()` |
| Python | `.py` | functions, classes (`Class.method`), `UPPER_CASE` constants | `import`, `from … import`, relative imports |
| Go | `.go` | funcs, methods (owner = receiver), types, interface methods, `const` specs | package path → directory |
| Rust | `.rs` | fns, structs/enums/unions/traits/aliases/consts, `impl` and trait methods; modules are transparent | `mod x;`, `use crate::/super::/self::` |
| Java | `.java` | classes, interfaces, enums, records, annotation types (nested ones qualified), methods, constructors, `static final` fields, enum constants | `import a.b.C` → file |
| Kotlin | `.kt .kts` | classes, interfaces, objects, functions (extension receivers dropped), `const val`, typealiases, enum entries; companions are transparent | `import a.b.C` → file |
| C# | `.cs` | types, methods, properties (listed as members), `const` / `static readonly`, enum members, delegates; namespaces are transparent | `using` / `global using` / aliases → file by `RootNamespace`/`AssemblyName` from `.csproj`, then path convention |
| Swift | `.swift` | classes/structs/enums/protocols/actors, extensions (members owned by the extended type), funcs, inits, typealiases, enum cases | `import` → file by `Package.swift` target `path`, then path convention |
| PHP | `.php .phtml` | classes, interfaces, traits, enums, functions, methods, class constants, enum cases; namespaces are transparent | `use`, `require`/`include` |
| Ruby | `.rb .rake .gemspec` | classes/modules (`A::B` paths joined with `.`), `def` (incl. `self.`), constants | `require`, `require_relative` |
| C / C++ | `.c .h .cc .cpp .cxx .hpp .hh .hxx .ipp` | functions and prototypes, methods (also out-of-line `A::f`), classes/structs/unions/enums and enumerators, typedefs/`using`, macros, `const` variables; namespaces and `extern "C"` are transparent | `#include "…"` |
| Scala | `.scala .sc` | classes/traits/objects/enums, defs, type aliases, enum cases | — |
| Dart | `.dart` | classes/mixins/enums/extensions, functions, methods, constants | — |
| Lua | `.lua` | functions (`M.f`, `M:f`, locals), exact `end` ranges | — |
| Shell | `.sh .bash .zsh` | functions, `readonly` / `declare -r` constants | — |
| Zig | `.zig` | fns, structs/enums/unions, error sets, constants | — |
| Elixir | `.ex .exs` | modules, defs, types | — |
| Erlang | `.erl .hrl` | records, types, macros, functions | — |
| Haskell | `.hs` | modules, data/newtype/classes, type families, definitions | — |
| OCaml | `.ml .mli` | modules, types, lets, externals, exceptions | — |
| Julia | `.jl` | modules, structs, functions, macros, constants | — |
| R | `.R .r` | functions, S4 classes, generics | — |
| Perl | `.pl .pm` | packages, subs, constants | — |
| SQL | `.sql` | tables, views, functions, procedures | — |
| Protobuf | `.proto` | messages, enums, services | — |
| Terraform | `.tf .tfvars` | resources, data sources, variables, outputs, modules | — |
| Objective-C | `.m .mm` | interfaces, implementations, methods (selectors), protocols | — |

Anything else is still indexed as a file (it can be found, ranked and packed); it just has no symbols or edges.

## What an extractor reports

- **API surface**: module/top-level declarations plus members of types. Function bodies are not entered, so local and nested helpers are not symbols (`tome slice` still returns the whole enclosing body).
- **Names**: members are `Owner.member`; nested types are `Outer.Inner`; namespaces/packages/modules never appear in names.
- **Overloads**: the first declaration keeps `path:name`; later ones get a stable `path:name#2`, `#3`, … suffix, so every overload stays addressable by `slice` and `edit`.
- **Lines**: `start` is the line of the declared name; `end` is the last line of the declaration (closing brace, `end`, or the end of the statement).

## Robust against hostile source

Comments, strings and literals are masked per language before any scan (Rust raw/byte strings and nested comments, C# verbatim and interpolated strings, Ruby heredocs and regex literals, PHP heredocs and attributes, Swift/Kotlin nested comments and raw strings, Go raw strings). Every scan is bounded by a per-file work budget. A test feeds each extractor empty input, 30 000-character lines, 3 000-deep nesting, unclosed strings/comments, binary junk and random token soup, and requires: no exception, under 3 s, valid line ranges.

## Known limits

- **C / C++**: template-heavy headers lose some members; `#if` branches that split one brace keep only the first branch.
- **C#**: properties are reported as members without their accessors. Namespace→file edges use `.csproj` `RootNamespace`/`AssemblyName` when present, otherwise path conventions.
- **Swift**: module→file edges use `Package.swift` target paths when present, otherwise path conventions (`Sources/Module/…`).
- **Ruby**: `%w[]`/`%q{}` literals are masked; some nested heredoc forms can still desynchronise `end` matching; code that builds classes dynamically is invisible.

- All languages: macro- or code-generated declarations are not seen.

## Adding a language

Brace languages are a rule table (`src/extract/gen/<lang>.ts`: a mask config plus anchored regexes with a context, a `make` function, and optional `open` for bodies) registered in `src/extract/gen/registry.ts`; indentation-driven languages use `scanLines` with an `LSpec` (`layout.ts` / `layout2.ts`); import edges go in `src/extract/gen/imports.ts`. Add a grader to `bench/oracle/lang/run.mjs` and a fixture via `bench/oracle/lang/make-fixtures.sh` first, then iterate until the numbers in BENCHMARK.md hold. Each source file stays within 100 effective lines (`bun run check-loc`).
