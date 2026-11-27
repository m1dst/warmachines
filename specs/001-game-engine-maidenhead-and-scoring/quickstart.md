# Quickstart: Game Engine — Maidenhead Mapping, QSO Eligibility and Scoring

## Prerequisites

Node 22 LTS, npm 10; repository cloned; `npm ci` at the root (workspaces).

## Run the tests

```bash
npm test -w packages/shared          # callsign, time, mode, band, station, fingerprint, sha256, canonical JSON
npm test -w packages/game-engine     # mapping (all 100 cells), eligibility, selection, scoring, ranking, rules, replay
npm test -w packages/game-engine -- --run test/golden   # golden-game reproduction only
npm run typecheck                    # tsc --noEmit across workspaces
```

Expected: all suites green; `purity.test.ts` confirms no forbidden imports/globals; `perf.test.ts`
reports median compute time for 5,000 contacts (< 5 ms).

## Verify the reference mapping by hand

```bash
npx tsx -e "import {locatorToCell,DEFAULT_REGION} from './packages/game-engine/src/index.ts';
for (const l of ['JO20','JO31','JO40','JN58','JN69','jo31ab12','JN05','KN15']) console.log(l, locatorToCell(DEFAULT_REGION,l));"
```

Expected: B3, C2, D3, E5, F4, C2, off_board, off_board.

## Replay a synthetic month

```bash
npm run simulate -- --fixture tests/fixtures/synthetic/month-small.json --seed 1 --out .wm/sim/
```

(`npm run simulate` is delivered by `009-simulation-and-balancing`; it calls `replayGame`.)
Re-running with shuffled input (`--shuffle 42`) must produce an identical `results.json` hash.

## Add a golden game

1. Create `packages/game-engine/test/golden/<name>.json` with `rules`, `fleet`, `players[].qsos`
   (synthetic callsigns only, never data from `data/private/`).
2. Run `npm test -w packages/game-engine -- --run test/golden -u` once to record `expected`,
   review the diff manually, commit. Thereafter any change to `expected` requires an engine
   major-version bump and an ADR (ADR-0006).
