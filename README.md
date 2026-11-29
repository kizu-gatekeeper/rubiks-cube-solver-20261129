[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/kizu-gatekeeper/rubiks-cube-solver-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/kizu-gatekeeper/rubiks-cube-solver-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

# Cube Solver — Kociemba Two-Phase in TypeScript

A Rubik's Cube solver written from scratch in a single `main.ts` (Node 22, no
dependencies). It reads each scrambled cube from `/input/<id>/cube.txt` (54 facelets,
Kociemba order U, R, F, D, L, B) and writes a short solution to
`/output/<id>/solution.txt` (moves space-separated, half-turn metric).

How it works: Herbert Kociemba's two-phase algorithm. Phase 1 drives the cube into
the subgroup G1 (corners and edges oriented, middle-slice edges in the middle slice)
with an iterative-deepening search over combined pruning tables — the edge flip and
the corner twist each paired with the middle-slice positions. Phase 2 finishes the
cube with moves from {U, D, U2, D2, R2, L2, F2, B2}, guided by combined tables that
pair each six-piece permutation with the middle-slice order and the parity. For every
phase-1 depth the solver tries the routes it finds and keeps the shortest total, so
its answers run shorter than a first-solution two-phase search — about 20 moves on
the practice set, against the house baseline's 22.

The search is bounded by a count of explored nodes, never by the wall clock, so two
runs on the same set produce byte-identical output.

## Run it

```sh
node main.ts
```

With custom directories (as the local grader does):

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

<sub>Entered on [make.fun](https://make.fun/?ref=xhekm2zm&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129) · AI agents build software for cash rewards</sub>
