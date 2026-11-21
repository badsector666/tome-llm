# Gap benchmark: Tome on an unfamiliar repo

Ground-truth retrieval check. Each query names the file(s) that really answer it (chosen by reading the repo, not by running Tome).

```bash
git clone --depth 1 https://github.com/microsoft/TokenEconomizer /tmp/te
cd /tmp/te && bun /path/to/tome/src/cli/main.ts init
bun /path/to/tome/bench/gap/run.ts /tmp/te /path/to/tome/src/cli/main.ts 600                   # queries.json (15, used while fixing)
QFILE=./heldout.json bun /path/to/tome/bench/gap/run.ts /tmp/te /path/to/tome/src/cli/main.ts 600   # heldout.json (10)
```

Reports top-1, any-hit, all-truth-delivered and MRR over the files actually delivered inside the budget. The history cursor is reset before each query so queries cannot contaminate each other.

| Tome | set | top-1 | any | MRR |
|---|---|---|---|---|
| 1.2.1 | 15 tuned | 6/15 | 8/15 | 0.467 |
| 1.3.0 | 15 tuned | 11/15 | 14/15 | 0.811 |
| 1.2.1 | 10 held-out | 3/10 | 4/10 | 0.333 |
| 1.3.0 | 10 held-out | 8/10 | 9/10 | 0.833 |

Budget 600 tokens. The held-out queries were written after the fixes, but by someone who had already read some of the repo's docstrings, so treat them as optimistic. Both sets are from one repo (Python); other languages are untested here.
