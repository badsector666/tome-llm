# Tome vs peers (2026)

Peer figures are the claims in their published READMEs, not measurements made here. Tome's own accuracy numbers are in [BENCHMARK.md](./BENCHMARK.md).

Tome’s bet: **Position** (tiny cursor) + budgeted materialize + zero deps + tool-not-dependency.
Most peers either dump a full skeleton or build a heavy knowledge graph.

| Package | Core idea | Token claim | Deps | MCP | Closest to Tome |
|---------|-----------|-------------|------|-----|-----------------|
| **Tome** | Position + Pareto focus under budget | Extreme minimal (150–800 tok typical) | Zero | 18 tools | — |
| mcp-codebase-index | Structural index, 17–18 query tools | ~87% | Zero (Python) | Yes | Closest peer |
| codebase-memory-mcp | Full code graph, 150+ langs | ~99–120× structural | C binary | Yes | Different (graph) |
| reducethemtokens (rtt) | Full-repo skeleton once | ~90%+ | Light | Optional | Skeleton cousin |
| T-Zero | AST skeleton + 21 tools | ~95% | Python | Yes | Heavier AST |
| Repomix | One-shot pack / compress | ~70% | Node | Optional | Dump, not cursor |
| Context Bunker | tree-sitter + SQLite | ~90% | Bun+ | Yes | Heavier |
| Scout | Hierarchical file cards | 200–700× vs dump | CLI | — | Packing idea |

## When to prefer Tome

- You want the **smallest** recurring context between turns
- Zero deps / Bun / strict LOC matter
- Tool must never become a project dependency
- Orchestration (“what to open under budget”) > full map

## When to prefer others

- Deep call-chain / multi-lang graph → codebase-memory-mcp
- One big orientation skeleton for a new session → rtt
- Rich offline query surface → mcp-codebase-index / T-Zero

## Benchmark posture

Tome measures: tokens used, focus precision, init/update latency, position size.
Cross-tool numbers are cited from upstream READMEs; live head-to-head requires installing those tools.
