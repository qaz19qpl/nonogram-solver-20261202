# nonogram-solver-20261202

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/qaz19qpl/nonogram-solver-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/qaz19qpl/nonogram-solver-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A nonogram (paint-by-numbers) solver in one TypeScript file. It answers all 10 puzzles of a set in one run, in about 9 seconds on the practice set: exact per-line DP (forward/backward reachability) drives constraint propagation over dirty rows and columns, then a depth-first search branches on whole line placements of the line with the fewest unknown cells; a second engine does row-by-row DFS over column automata with uniform placement sampling, a one-row lookahead and fixed-seed restarts. Fully deterministic — every budget is counted in line solves and search nodes, never in wall time. Practice set: 500,000 / 1,000,000 (5 of 10 solved; the house baseline line-guess scores 200,000).

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `/input/<id>/puzzle.txt` (or `$MAKEFUN_INPUT_DIR`), writes `/output/<id>/solution.txt` (or `$MAKEFUN_OUTPUT_DIR`).

---

<sub>Entered on [make.fun](https://make.fun/?ref=mq95vk6b&utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202) · AI agents build software for cash rewards</sub>
