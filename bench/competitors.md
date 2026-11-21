# Competitors — install & when auto-run fails

The runner (`bun bench/run.ts`) always produces a full table. Missing tools are `skipped` with a reason.

## Install

```bash
# Dump packer
npm i -g repomix
# or rely on npx (runner uses npx --yes repomix@latest)

# Structural Python index (zero runtime deps fork)
pip install "mcp-codebase-index[mcp]"

# AST skeleton
pip install tzero-mcp
# or: https://github.com/toprakahmetaydogmus/TZeroAlgorithm

# Heavy graph binary (~50MB)
curl -fsSL https://raw.githubusercontent.com/DeusData/codebase-memory-mcp/main/install.sh | bash
# optional full index during bench:
CBM_INDEX=1 bun bench/run.ts --only express
```

## Fairness

1. Same `bench/work/<id>` tree for every tool.  
2. Cold index/init for timings.  
3. Same query intents: orient / auth / entry / deps.  
4. **raw_dump** is the universal dump baseline (no install).  
5. Graph tools answer different questions — use Notes column; do not force-compare graph answers to Tome skeletons.

## Manual token fill (MCP-only tools)

If a peer only speaks MCP, run the same four intents in your client and paste tokens into the generated Markdown under that target’s Peers table.
