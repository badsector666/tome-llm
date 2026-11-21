# Tome benchmark suite (Tome + competitors)

One command measures **Tome** and available peers on every configured target.

```
bench/
  targets.json      # tiers S/A/B, queries, competitor install hints
  run.ts            # unified entry
  lib/              # clone, tome-runner, peers, report, paths
  work/             # clones (gitignored)
  results/          # JSON + Markdown (gitignored)
  competitors.md    # install notes + manual fill-in if a peer is skipped
```

## Run everything

```bash
# from tome repo root
bun bench/run.ts                 # default: ALL tiers S+A+B + peers
bun bench/run.ts --tier S        # smoke only
bun bench/run.ts --tier A        # S+A
bun bench/run.ts --only hono
bun bench/run.ts --force         # re-clone git targets
bun bench/run.ts --skip-clone    # reuse bench/work/*
bun bench/run.ts --skip-repomix  # faster; still has raw_dump baseline
bun bench/run.ts --tome-only     # Tome metrics only
bun bench/run.ts --list
```

npm scripts:

```bash
bun run bench          # full
bun run bench:s
bun run bench:a
bun run bench:list
```

## What is measured

### Tome (always)

1. Cold `init` → ms, files, symbols  
2. `position` cursor  
3. Queries: `orient` (cascade 800), `auth` (focus 600), `entry` (focus 500), `deps` (cascade 700)

### Peers (auto when installed)

| Tool | Metric |
|------|--------|
| **raw_dump** | Always — all source-ish files concatenated, tokens ≈ chars/4 |
| **repomix** | One-shot pack tokens (`npx repomix`) |
| **mcp-codebase-index** | Index time if CLI installed |
| **tzero** | AST ultra-skeleton tokens if Python package installed |
| **codebase-memory-mcp** | Binary presence; set `CBM_INDEX=1` for full index |

Skipped peers still appear in the report with `status: skipped` and an install hint — the suite never aborts.

## Report

`bench/results/bench-<timestamp>.md` includes:

- Tool footprint table  
- Per-target token columns for Tome + dumps + T-Zero  
- **Savings vs raw_dump** = `1 - tome_orient / raw_dump`  
- Per-query focus paths and peer notes  

## Targets (from targets.json)

| Tier | Targets |
|------|---------|
| **S** | tome-self, express |
| **A** | fastify, hono, zod |
| **B** | vite, nestjs-core (`packages/core`) |

## Offline

```bash
# machine with network
bun bench/run.ts --tier B

# copy bench/work/ elsewhere, then
bun bench/run.ts --tier B --skip-clone
```

## Install peers (optional)

See [competitors.md](./competitors.md). Minimum useful comparison is **Tome + raw_dump** (no extra installs). Add Repomix/T-Zero when you want published packer/skeleton numbers in the same table.

## Ground-truth oracle (`bench/oracle/`)

`run.ts` measures token savings; `oracle/` measures whether Tome found the *right thing*. See [oracle/README.md](./oracle/README.md).

## Stress rounds (`bench/stress/`)

What must never break, and what breaking it looked like: [stress/README.md](./stress/README.md). Run: `bun run stress`.
