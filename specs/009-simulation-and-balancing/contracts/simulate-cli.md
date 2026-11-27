# Contract: `npm run simulate`

```text
npm run simulate -- [inputs] [parameters] [outputs]
```

Exit statuses: 0 success; 2 invalid parameters / missing input / refused path (`INVALID_PARAMETER`,
`NO_INPUT`, `INPUT_PATH_REFUSED`, `OUTPUT_PATH_REFUSED`, `CSV_MISSING_COLUMN`); 3 export refused
(`EXPORT_CONTAINS_CALLSIGN`); 1 unexpected failure. All validation happens before data processing.

## Inputs (at least one; may be combined)

| Flag | Meaning |
|---|---|
| `--input-csv <file>` (repeatable) | club CSV export; must be under `data/private/` or `tests/fixtures/synthetic/`, or outside the repository |
| `--input-adif <file\|dir>` (repeatable) | ADIF file or directory (recursive `.adi`/`.adif`); same path rule |
| `--adif-player <CALL>` | station fallback for ADIF logs without `STATION_CALLSIGN`/`OPERATOR` |
| `--synthetic` | use the generator |
| `--synthetic-stations N` / `--synthetic-months N` / `--synthetic-start YYYY-MM` / `--synthetic-qsos N` / `--synthetic-dispersion x` / `--synthetic-ft8-share x` / `--synthetic-missing-locator-share x` / `--synthetic-decay-km N` / `--synthetic-region <id>` | generator parameters (defaults in data-model §2) |
| `--write-synthetic <path>` | write generated data instead of simulating; format by extension `.csv` (club format), `.adi` (ADIF), `.sql` (demo dataset); path must be under `tests/fixtures/synthetic/`, `data/private/`, or outside the repository |

## Parameters

| Flag | Default |
|---|---|
| `--allowances <list>` | `100,150,200,250` |
| `--fleets <list>` | `classic-14,research-17,compact-10,light-12` |
| `--fleet-custom <lengths>` (repeatable, e.g. `2,2,3,3,4`) | — (ids `custom-1`, `custom-2`, …) |
| `--regions <list>` | `central-europe-v1,central-europe-east-v1` |
| `--region-file <file>` (repeatable) | — |
| `--masks <default\|all-eligible\|id>` | `default` |
| `--mask-file <file>` | — |
| `--no-touch` | off |
| `--placements N` | `1000` |
| `--seed <text>` | `wm-sim-v1` |
| `--from YYYY-MM` / `--to YYYY-MM` | all months |
| `--exact` | off (engine scorer in loop) |

## Outputs

| Flag | Default | Rule |
|---|---|---|
| `--out-dir <dir>` | `simulation-output/` | if inside repo, must be gitignored |
| `--export-report <file>` | — | aggregate only; callsign scan; small counts `<3` |
| `--write-pseudonym-map` | off | writes `data/private/simulation/<runId>-pseudonyms.csv` |
| `--json` | off | prints `{runId, outDir, configurations, infeasible[], rejects}` on stdout |
| `--quiet` | off | suppress progress (stderr) |

Progress (stderr): `config 7/32 250|classic-14|central-europe-v1|… placements 1000/1000 (12.3 s)`.
Timing is printed to stderr only, never written to output files.

## `npm run mask:generate -- … --activity <file>` (002 script; JSON form added by this feature)

002's `--activity` already accepts the raw club CSV. This feature extends 002's reader
`scripts/lib/activity.ts` to also accept `activity-evidence-<regionId>.json` (detected by `.json`
extension; data-model §6; `regionId` must match the `--region` file's id). Either source yields the
same `activityStations` per cell in the mask review; eligibility is never changed by activity alone.
Example: `npm run mask:generate -- --region config/regions/central-europe-east-v1.json --land config/geo/central-europe-east-v1.land.geojson --activity simulation-output/<runId>/activity-evidence-central-europe-east-v1.json --out config/masks/central-europe-east-v1.json --version 1 --generated-at <ISO>`
