# Rubik's Cube solver — run 20261206

Herbert Kociemba's two-phase algorithm, implemented from scratch in a single
`main.ts` (Node 22, no dependencies): a cubie model, the standard coordinates
(corner twist, edge flip, slice, corner/edge permutation), pruning tables
built at startup by breadth-first search, and an iterative-deepening
two-phase search in three cube orientations (U/D, R/L, F/B axes).

The search is cut off by a node budget (50M nodes for the whole 10-cube set),
never by the clock, so two executions write byte-identical output. Each cube
takes an equal share of whatever budget is left, so easy cubes hand their
slack to hard ones.

Local practice-set score (kit grade-local, process driver): **647.940**
vs house baseline two-phase 1.0.0 at 585.405 (+10.7%), 10/10 answered,
wall ~4.3 s of the 60 s budget. See LEDGER.md for the budget curve
(50M/100M/200M) and why 50M was chosen: the 29 Nov entry at 300M scored
higher locally (~14 s wall) yet timed out on the server, so this run trades
~2% of score for a wall far inside the budget.
