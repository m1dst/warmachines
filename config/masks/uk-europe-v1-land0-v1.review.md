# Eligibility mask review: `uk-europe-v1-land0-v1`

- Region: UK and north-west Europe (8°W–12°E, 49°N–59°N) (`uk-europe-v1`), 10×10
- Generated: 2026-12-05T12:02:29Z
- Method: Natural Earth 1:10m land minus lakes; 100x100 samples per cell; eligible if land >= 0.01%; overrides: 0; activity evidence: 3284 on-board FT8 QSOs from 21 stations (authorised club data; aggregated, no callsigns)
- Eligible cells: **79 / 100**

## Map (■ eligible, · blocked; number = land %)

```text
     A    B    C    D    E    F    G    H    I    J    
  1  ■ 13 ■ 34 ■ 24 ·  0 ·  0 ·  0 ■ 10 ■ 86 ■ 42 ■ 32 
  2  ■ 20 ■ 84 ■ 67 ■  3 ·  0 ·  0 ·  0 ■  0 ■ 16 ■ 22 
  3  ■  7 ■ 86 ■ 67 ·  0 ·  0 ·  0 ·  0 ·  0 ■ 80 ■ 24 
  4  ■ 26 ■ 57 ■ 97 ■ 15 ·  0 ·  0 ·  0 ·  0 ■ 71 ■ 51 
  5  ■ 96 ■ 30 ■ 71 ■ 62 ·  0 ·  0 ·  0 ■  0 ■ 59 ■ 38 
  6  ■ 91 ■  8 ■ 66 ■ 97 ■  7 ·  0 ■ 12 ■ 54 ■ 84 ■ 99 
  7  ■ 77 ■ 15 ■100 ■100 ■ 76 ·  0 ■ 59 ■100 ■100 ■100 
  8  ■  1 ■ 22 ■ 85 ■100 ■ 54 ■ 29 ■ 97 ■100 ■100 ■100 
  9  ·  0 ■ 33 ■ 44 ■ 24 ■ 30 ■100 ■100 ■100 ■100 ■100 
 10  ■  0 ■  0 ■  1 ■ 38 ■ 87 ■100 ■100 ■100 ■100 ■100 
```

## Fleet feasibility

- standard-14: OK
- classic-17: OK
- light-12: OK
- skirmish-10: OK

## Review process

1. Check each blocked/eligible decision below against an atlas; sea-majority squares stay blocked.
2. Activity counts are evidence only — a square worked by a single station is not made eligible.
3. To change a decision add `{"<label>": {"eligible": true|false, "reason": "…"}}` to `config/masks/uk-europe-v1.overrides.json`, bump `--version`, re-run, and commit both files.
4. New masks only affect games created afterwards (rules snapshots are immutable).

## Per-cell notes

| Cell | Decision and evidence |
|---|---|
| A1 | IO68: land 13% → eligible (threshold 0.01%); activity 2 stations / 2 FT8 QSOs |
| B1 | IO78: land 34% → eligible (threshold 0.01%); activity 2 stations / 2 FT8 QSOs |
| C1 | IO88: land 24% → eligible (threshold 0.01%); activity 1 stations / 4 FT8 QSOs |
| D1 | IO98: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| E1 | JO08: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| F1 | JO18: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| G1 | JO28: land 10% → eligible (threshold 0.01%); activity 1 stations / 1 FT8 QSOs |
| H1 | JO38: land 86% → eligible (threshold 0.01%); activity 3 stations / 4 FT8 QSOs |
| I1 | JO48: land 42% → eligible (threshold 0.01%); activity 8 stations / 12 FT8 QSOs |
| J1 | JO58: land 32% → eligible (threshold 0.01%); activity 2 stations / 2 FT8 QSOs |
| A2 | IO67: land 20% → eligible (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| B2 | IO77: land 84% → eligible (threshold 0.01%); activity 2 stations / 3 FT8 QSOs |
| C2 | IO87: land 67% → eligible (threshold 0.01%); activity 4 stations / 5 FT8 QSOs |
| D2 | IO97: land 3% → eligible (threshold 0.01%); activity 2 stations / 3 FT8 QSOs |
| E2 | JO07: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| F2 | JO17: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| G2 | JO27: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| H2 | JO37: land 0% → eligible (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| I2 | JO47: land 16% → eligible (threshold 0.01%); activity 6 stations / 15 FT8 QSOs |
| J2 | JO57: land 22% → eligible (threshold 0.01%); activity 6 stations / 39 FT8 QSOs |
| A3 | IO66: land 7% → eligible (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| B3 | IO76: land 86% → eligible (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| C3 | IO86: land 67% → eligible (threshold 0.01%); activity 7 stations / 14 FT8 QSOs |
| D3 | IO96: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| E3 | JO06: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| F3 | JO16: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| G3 | JO26: land 0% → blocked (threshold 0.01%); activity 1 stations / 1 FT8 QSOs |
| H3 | JO36: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| I3 | JO46: land 80% → eligible (threshold 0.01%); activity 5 stations / 39 FT8 QSOs |
| J3 | JO56: land 24% → eligible (threshold 0.01%); activity 5 stations / 54 FT8 QSOs |
| A4 | IO65: land 26% → eligible (threshold 0.01%); activity 5 stations / 13 FT8 QSOs |
| B4 | IO75: land 57% → eligible (threshold 0.01%); activity 7 stations / 25 FT8 QSOs |
| C4 | IO85: land 97% → eligible (threshold 0.01%); activity 7 stations / 46 FT8 QSOs |
| D4 | IO95: land 15% → eligible (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| E4 | JO05: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| F4 | JO15: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| G4 | JO25: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| H4 | JO35: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| I4 | JO45: land 71% → eligible (threshold 0.01%); activity 3 stations / 13 FT8 QSOs |
| J4 | JO55: land 51% → eligible (threshold 0.01%); activity 11 stations / 47 FT8 QSOs |
| A5 | IO64: land 96% → eligible (threshold 0.01%); activity 6 stations / 15 FT8 QSOs |
| B5 | IO74: land 30% → eligible (threshold 0.01%); activity 6 stations / 53 FT8 QSOs |
| C5 | IO84: land 71% → eligible (threshold 0.01%); activity 2 stations / 2 FT8 QSOs |
| D5 | IO94: land 62% → eligible (threshold 0.01%); activity 5 stations / 18 FT8 QSOs |
| E5 | JO04: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| F5 | JO14: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| G5 | JO24: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| H5 | JO34: land 0% → eligible (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| I5 | JO44: land 59% → eligible (threshold 0.01%); activity 8 stations / 15 FT8 QSOs |
| J5 | JO54: land 38% → eligible (threshold 0.01%); activity 8 stations / 14 FT8 QSOs |
| A6 | IO63: land 91% → eligible (threshold 0.01%); activity 4 stations / 6 FT8 QSOs |
| B6 | IO73: land 8% → eligible (threshold 0.01%); activity 2 stations / 5 FT8 QSOs |
| C6 | IO83: land 66% → eligible (threshold 0.01%); activity 7 stations / 29 FT8 QSOs |
| D6 | IO93: land 97% → eligible (threshold 0.01%); activity 6 stations / 40 FT8 QSOs |
| E6 | JO03: land 7% → eligible (threshold 0.01%); activity 2 stations / 11 FT8 QSOs |
| F6 | JO13: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| G6 | JO23: land 12% → eligible (threshold 0.01%); activity 1 stations / 2 FT8 QSOs |
| H6 | JO33: land 54% → eligible (threshold 0.01%); activity 7 stations / 24 FT8 QSOs |
| I6 | JO43: land 84% → eligible (threshold 0.01%); activity 11 stations / 42 FT8 QSOs |
| J6 | JO53: land 99% → eligible (threshold 0.01%); activity 6 stations / 15 FT8 QSOs |
| A7 | IO62: land 77% → eligible (threshold 0.01%); activity 1 stations / 8 FT8 QSOs |
| B7 | IO72: land 15% → eligible (threshold 0.01%); activity 5 stations / 8 FT8 QSOs |
| C7 | IO82: land 100% → eligible (threshold 0.01%); activity 8 stations / 32 FT8 QSOs |
| D7 | IO92: land 100% → eligible (threshold 0.01%); activity 9 stations / 85 FT8 QSOs |
| E7 | JO02: land 76% → eligible (threshold 0.01%); activity 6 stations / 35 FT8 QSOs |
| F7 | JO12: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| G7 | JO22: land 59% → eligible (threshold 0.01%); activity 14 stations / 126 FT8 QSOs |
| H7 | JO32: land 100% → eligible (threshold 0.01%); activity 13 stations / 55 FT8 QSOs |
| I7 | JO42: land 100% → eligible (threshold 0.01%); activity 12 stations / 41 FT8 QSOs |
| J7 | JO52: land 100% → eligible (threshold 0.01%); activity 7 stations / 29 FT8 QSOs |
| A8 | IO61: land 1% → eligible (threshold 0.01%); activity 3 stations / 5 FT8 QSOs |
| B8 | IO71: land 22% → eligible (threshold 0.01%); activity 2 stations / 5 FT8 QSOs |
| C8 | IO81: land 85% → eligible (threshold 0.01%); activity 13 stations / 79 FT8 QSOs |
| D8 | IO91: land 100% → eligible (threshold 0.01%); activity 15 stations / 1272 FT8 QSOs |
| E8 | JO01: land 54% → eligible (threshold 0.01%); activity 7 stations / 69 FT8 QSOs |
| F8 | JO11: land 29% → eligible (threshold 0.01%); activity 10 stations / 19 FT8 QSOs |
| G8 | JO21: land 97% → eligible (threshold 0.01%); activity 12 stations / 91 FT8 QSOs |
| H8 | JO31: land 100% → eligible (threshold 0.01%); activity 10 stations / 71 FT8 QSOs |
| I8 | JO41: land 100% → eligible (threshold 0.01%); activity 11 stations / 46 FT8 QSOs |
| J8 | JO51: land 100% → eligible (threshold 0.01%); activity 6 stations / 28 FT8 QSOs |
| A9 | IO60: land 0% → blocked (threshold 0.01%); activity 0 stations / 0 FT8 QSOs |
| B9 | IO70: land 33% → eligible (threshold 0.01%); activity 3 stations / 8 FT8 QSOs |
| C9 | IO80: land 44% → eligible (threshold 0.01%); activity 6 stations / 9 FT8 QSOs |
| D9 | IO90: land 24% → eligible (threshold 0.01%); activity 11 stations / 25 FT8 QSOs |
| E9 | JO00: land 30% → eligible (threshold 0.01%); activity 5 stations / 9 FT8 QSOs |
| F9 | JO10: land 100% → eligible (threshold 0.01%); activity 8 stations / 18 FT8 QSOs |
| G9 | JO20: land 100% → eligible (threshold 0.01%); activity 10 stations / 43 FT8 QSOs |
| H9 | JO30: land 100% → eligible (threshold 0.01%); activity 11 stations / 68 FT8 QSOs |
| I9 | JO40: land 100% → eligible (threshold 0.01%); activity 11 stations / 68 FT8 QSOs |
| J9 | JO50: land 100% → eligible (threshold 0.01%); activity 8 stations / 35 FT8 QSOs |
| A10 | IN69: land 0% → eligible (threshold 0.01%); activity 1 stations / 1 FT8 QSOs |
| B10 | IN79: land 0% → eligible (threshold 0.01%); activity 2 stations / 2 FT8 QSOs |
| C10 | IN89: land 1% → eligible (threshold 0.01%); activity 12 stations / 73 FT8 QSOs |
| D10 | IN99: land 38% → eligible (threshold 0.01%); activity 2 stations / 2 FT8 QSOs |
| E10 | JN09: land 87% → eligible (threshold 0.01%); activity 6 stations / 15 FT8 QSOs |
| F10 | JN19: land 100% → eligible (threshold 0.01%); activity 5 stations / 13 FT8 QSOs |
| G10 | JN29: land 100% → eligible (threshold 0.01%); activity 6 stations / 16 FT8 QSOs |
| H10 | JN39: land 100% → eligible (threshold 0.01%); activity 9 stations / 44 FT8 QSOs |
| I10 | JN49: land 100% → eligible (threshold 0.01%); activity 14 stations / 66 FT8 QSOs |
| J10 | JN59: land 100% → eligible (threshold 0.01%); activity 7 stations / 30 FT8 QSOs |
