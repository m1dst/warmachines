# Quickstart: Simulation and Balancing (validation guide)

Interfaces: [contracts/simulate-cli.md](contracts/simulate-cli.md); outputs:
[contracts/output-schemas.md](contracts/output-schemas.md); data: [data-model.md](data-model.md).

## Prerequisites

Node ≥ 22, `npm ci`. No hosting account needed. Real data, if used, must be in `data/private/` (C-10).

## Scenario A — synthetic fixture, small run (US1, US2)

```bash
npm run simulate -- --input-csv tests/fixtures/synthetic/club-export-small.csv --placements 200 --json
# → {"runId":"…","outDir":"simulation-output/<runId>","configurations":32,…}
ls simulation-output/<runId>/      # run.json results.json configurations.csv players.csv cells.csv availability.csv rejects.csv activity-evidence-*.json summary.md
npm run simulate -- --input-csv tests/fixtures/synthetic/club-export-small.csv --placements 200 --quiet
sha256sum simulation-output/<runId>/*   # identical to the first run
```

Expected: same `runId`; identical digests; `summary.md` comparison table has 32 rows (or fewer +
infeasible list); `git status` shows nothing new (output folder gitignored).

## Scenario B — CSV ≡ ADIF (US4)

```bash
npm run simulate -- --input-adif tests/fixtures/synthetic/club-export-small.adi --placements 200 --json
```
Expected: `results.json` metrics equal Scenario A's (run ids differ because input digests differ).

## Scenario C — synthetic generator (US3)

```bash
npm run simulate -- --synthetic --synthetic-stations 25 --synthetic-months 12 --placements 1000
npm run simulate -- --synthetic --seed demo-v1 --write-synthetic data/private/tmp-demo.csv
npm run simulate -- --synthetic --seed fixture-small-v1 --synthetic-stations 6 --synthetic-months 2 --synthetic-start 2026-10 --synthetic-qsos 120 --write-synthetic data/private/check.csv
diff data/private/check.csv tests/fixtures/synthetic/club-export-small.csv   # no differences
```
Expected (first command, typical laptop): completes ≤ 10 min (SC-903).

## Scenario D — real data (organiser only, US1/US5)

```bash
npm run simulate -- --input-csv data/private/club-export-2026.csv --write-pseudonym-map
npm run simulate -- --input-csv data/private/club-export-2026.csv --export-report data/private/report-draft.md
npm run simulate -- --input-csv ./club-export.csv     # file in repo root → exit 2 INPUT_PATH_REFUSED
```
Review `report-draft.md` (aggregate only, `<3` suppression) before copying figures into
`docs/SIMULATION_REPORT.md`.

## Scenario E — activity evidence → mask review (US6)

```bash
npm run mask:generate -- --region config/regions/central-europe-v1.json --land config/geo/central-europe-v1.land.geojson \
  --activity simulation-output/<runId>/activity-evidence-central-europe-v1.json \
  --out data/private/mask-check.json --version 99 --generated-at 2026-11-27T00:00:00Z
```
Expected: mask review metadata shows activity counts; eligibility unchanged for sea-majority cells.

## Automated

`npm test -- packages/game-engine/test/simulation tests/unit/scripts/simulate` (includes parity,
determinism vs `tests/fixtures/synthetic/golden-digests.json`, privacy scan).
