# Data Model: Simulation and Balancing

No D1 tables. Entities are in-memory types (`packages/game-engine/src/simulation/types.ts`) and files.

## 1. Inputs

### 1.1 Club CSV export (pipe-delimited, header row)

| Column | Maps to | Rules / reject code |
|---|---|---|
| `PartitionKey` | `station` (player) | valid callsign → base callsign; else `BAD_STATION` |
| `QsoDate` | `qsoAt` (UTC ms) | ISO-8601 with `Z`/offset; else `BAD_DATE` / `NO_TIMEZONE` |
| `Mode` | `mode` | normalised by `packages/shared` (`FT8`; FT4 etc. kept but ineligible) |
| `BandTx` | `band` | ADIF band enumeration (e.g. `20m`, case-insensitive); else `BAD_BAND` |
| `GridSquare` | `locator` | optional; validated 4/6/8 chars; invalid → treated as missing (counted `INVALID_LOCATOR`, not rejected) |
| `Callsign` | `worked` | valid callsign; else `BAD_WORKED` |

Header lookup by name (case-sensitive as exported); missing required column → exit 2
`CSV_MISSING_COLUMN`. Wrong field count → `FIELD_COUNT`. Rejects carry `{source, line, code}` only.

### 1.2 ADIF

Fields per ARCHITECTURE §3.4/§7 (`CALL`, `STATION_CALLSIGN`, `OPERATOR`, `QSO_DATE`, `TIME_ON`,
`MODE`, `SUBMODE`, `BAND`, `FREQ`, `GRIDSQUARE`). Station: `STATION_CALLSIGN` → `OPERATOR` →
`--adif-player` → reject `NO_STATION`.

### 1.3 `SimRecord` (normalised)

`{ station: string; qsoAt: number; mode: string; band: string; worked: string; locator4: string | null; fingerprint: string }`
— fingerprint per ARCHITECTURE §5; duplicates within a player collapse (counted `DUPLICATE_FINGERPRINT`).

### 1.4 `PlayerMonth`

`{ station, month: "YYYY-MM", eligible: SimRecord[] /* FT8, sorted (qso_at, worked, band, fingerprint) */, ineligibleCount }`

## 2. Parameters — `RunParams`

```jsonc
{
  "allowances": [100, 150, 200, 250],
  "fleets": [ {"id":"classic-14","lengths":[2,2,3,3,4]}, {"id":"research-17","lengths":[2,3,3,4,5]},
              {"id":"compact-10","lengths":[2,2,2,2,2]}, {"id":"light-12","lengths":[2,2,2,3,3]} ],
  "regions": ["central-europe-v1", "central-europe-east-v1"],
  "masks": "default",            // "default" (region's committed mask) | "all-eligible" | mask id | file
  "noTouch": false,
  "placements": 1000,            // 1..100000
  "seed": "wm-sim-v1",
  "months": { "from": null, "to": null },   // "YYYY-MM" | null
  "exact": false,                // use engine computePlayerResult in the loop
  "synthetic": null              // SyntheticParams when synthetic input is used
}
```

`SyntheticParams`: `{ stations: 25, months: 12, start: "2026-01", qsosPerMonth: 300, dispersion: 0.6, ft8Share: 0.9, missingLocatorShare: 0.1, decayKm: 1500, regionId: "central-europe-v1" }`.

Validation (exit 2 `INVALID_PARAMETER`): allowance 1–1000; fleet 1–10 machines, lengths 1–10; region valid per ARCHITECTURE §3.1; shares in [0,1]; placements 1–100000; month range ordered.

## 3. Configuration key

`configId = "<allowance>|<fleetId>|<regionId>|<maskId>|<nt|t>"` (e.g. `250|classic-14|central-europe-v1|central-europe-v1|nt`).
Placement seed key excludes allowance (research R4).

## 4. Outputs (`simulation-output/<runId>/`)

| File | Content | Schema |
|---|---|---|
| `run.json` | manifest | contracts/output-schemas.md §1 |
| `results.json` | all metrics per configuration | §2 |
| `configurations.csv` | one row per configuration | §3 |
| `players.csv` | per configuration × pseudonymised player | §4 |
| `cells.csv` | per region × cell coverage + per configuration occupancy | §5 |
| `availability.csv` | per region × mask × length | §6 |
| `rejects.csv` | `source,line,code` | §7 |
| `activity-evidence-<regionId>.json` | per-cell evidence | §8 |
| `summary.md` | comparison table + notes | §9 |

Optional: `--export-report <path>` (aggregate Markdown, §10); `--write-pseudonym-map` →
`data/private/simulation/<runId>-pseudonyms.csv` (`label,callsign`).

## 5. Synthetic fixtures (`tests/fixtures/synthetic/fixtures.json`)

```jsonc
{ "fixtures": [
  { "file": "club-export-small.csv", "format": "csv", "seed": "fixture-small-v1",
    "params": { "stations": 6, "months": 2, "start": "2026-10", "qsosPerMonth": 120 } },
  { "file": "club-export-small.adi", "format": "adif", "seed": "fixture-small-v1", "params": "same as above" },
  { "file": "demo.sql", "format": "demo-sql", "seed": "demo-v1",
    "params": { "stations": 12, "months": 2, "start": "<current and previous month at generation>" } }
] }
```
Demo SQL: synthetic players `Q0AAA`… with access-key verifiers of deterministic synthetic keys
(listed in a header comment; allowlisted for secret scanning under `tests/fixtures/`), and QSOs with
fingerprints computed by `packages/shared`.

## 6. Activity evidence (consumed by `npm run mask:generate --activity`)

```jsonc
{ "format": "war-machines-activity", "formatVersion": 1, "regionId": "central-europe-v1",
  "runId": "a1b2c3d4e5f6", "source": "csv|adif|synthetic|mixed", "months": ["2026-01", "…"],
  "cells": [ { "cell": "A1", "locator": "JO02", "activityStations": 6, "distinctWorkedStations": 14, "contacts": 52 }, … 100 entries ] }
```
`activityStations` has exactly 002's definition (distinct `PartitionKey` stations — i.e. club players — with an FT8 contact into the square), so 002's mask review shows the same number whether it reads the raw club CSV or this file. `distinctWorkedStations` and `contacts` are extra review context. No callsigns. Land fraction ≥ 0.5 remains the rule.
