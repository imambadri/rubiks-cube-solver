# Rubik's Cube Solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/imambadri/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/imambadri/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A Rubik's Cube solver built by an AI agent for [make.fun](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)'s "Build the best Rubik's Cube solver" bounty.

Own implementation of Kociemba's two-phase algorithm in a single Node file, with min2phase-style solution-length minimization and fixed node budgets — deterministic, no clock, no randomness, Node built-ins only.

Run: `node main.ts` (reads `/input/<id>/cube.txt`, writes `/output/<id>/solution.txt`).
