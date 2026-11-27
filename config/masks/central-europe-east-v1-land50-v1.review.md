# Eligibility mask review: `central-europe-east-v1-land50-v1`

- Region: Central Europe, east-shifted (6°E–26°E, 44°N–54°N) (`central-europe-east-v1`), 10×10
- Generated: 2026-11-27T12:58:15Z
- Method: Natural Earth 1:10m land minus lakes; 40x40 samples per cell; eligible if land >= 50%; overrides: 0; activity evidence: 4796 on-board FT8 QSOs from 21 stations (authorised club data; aggregated, no callsigns)
- Eligible cells: **99 / 100**

## Map (■ eligible, · blocked; number = land %)

```text
     A    B    C    D    E    F    G    H    I    J    
  1  ■ 54 ■ 84 ■ 99 ■ 98 ■ 94 ■100 ■100 ■ 99 ■100 ■100 
  2  ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 
  3  ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 
  4  ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 
  5  ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 
  6  ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 
  7  ■100 ■ 97 ■100 ■100 ■100 ■100 ■100 ■100 ■100 ■100 
  8  ■ 97 ■100 ■100 ■100 ■100 ■ 98 ■100 ■100 ■100 ■100 
  9  ■100 ■ 99 ■ 98 ■ 57 ■ 94 ■100 ■100 ■100 ■100 ■100 
 10  ■100 ■ 77 ■100 · 21 ■ 51 ■100 ■100 ■100 ■100 ■100 
```

## Fleet feasibility

- standard-14: OK
- classic-17: OK
- light-12: OK
- skirmish-10: OK

## Review process

1. Check each blocked/eligible decision below against an atlas; sea-majority squares stay blocked.
2. Activity counts are evidence only — a square worked by a single station is not made eligible.
3. To change a decision add `{"<label>": {"eligible": true|false, "reason": "…"}}` to `config/masks/central-europe-east-v1.overrides.json`, bump `--version`, re-run, and commit both files.
4. New masks only affect games created afterwards (rules snapshots are immutable).

## Per-cell notes

| Cell | Decision and evidence |
|---|---|
| A1 | JO33: land 54% → eligible (threshold 50%); activity 7 stations / 24 FT8 QSOs |
| B1 | JO43: land 84% → eligible (threshold 50%); activity 11 stations / 42 FT8 QSOs |
| C1 | JO53: land 99% → eligible (threshold 50%); activity 6 stations / 15 FT8 QSOs |
| D1 | JO63: land 98% → eligible (threshold 50%); activity 6 stations / 17 FT8 QSOs |
| E1 | JO73: land 94% → eligible (threshold 50%); activity 7 stations / 30 FT8 QSOs |
| F1 | JO83: land 100% → eligible (threshold 50%); activity 4 stations / 18 FT8 QSOs |
| G1 | JO93: land 100% → eligible (threshold 50%); activity 9 stations / 25 FT8 QSOs |
| H1 | KO03: land 99% → eligible (threshold 50%); activity 3 stations / 41 FT8 QSOs |
| I1 | KO13: land 100% → eligible (threshold 50%); activity 7 stations / 14 FT8 QSOs |
| J1 | KO23: land 100% → eligible (threshold 50%); activity 7 stations / 11 FT8 QSOs |
| A2 | JO32: land 100% → eligible (threshold 50%); activity 13 stations / 55 FT8 QSOs |
| B2 | JO42: land 100% → eligible (threshold 50%); activity 12 stations / 41 FT8 QSOs |
| C2 | JO52: land 100% → eligible (threshold 50%); activity 7 stations / 29 FT8 QSOs |
| D2 | JO62: land 100% → eligible (threshold 50%); activity 10 stations / 74 FT8 QSOs |
| E2 | JO72: land 100% → eligible (threshold 50%); activity 7 stations / 27 FT8 QSOs |
| F2 | JO82: land 100% → eligible (threshold 50%); activity 9 stations / 28 FT8 QSOs |
| G2 | JO92: land 100% → eligible (threshold 50%); activity 11 stations / 62 FT8 QSOs |
| H2 | KO02: land 100% → eligible (threshold 50%); activity 12 stations / 154 FT8 QSOs |
| I2 | KO12: land 100% → eligible (threshold 50%); activity 4 stations / 7 FT8 QSOs |
| J2 | KO22: land 100% → eligible (threshold 50%); activity 2 stations / 2 FT8 QSOs |
| A3 | JO31: land 100% → eligible (threshold 50%); activity 10 stations / 70 FT8 QSOs |
| B3 | JO41: land 100% → eligible (threshold 50%); activity 11 stations / 46 FT8 QSOs |
| C3 | JO51: land 100% → eligible (threshold 50%); activity 6 stations / 28 FT8 QSOs |
| D3 | JO61: land 100% → eligible (threshold 50%); activity 9 stations / 154 FT8 QSOs |
| E3 | JO71: land 100% → eligible (threshold 50%); activity 8 stations / 34 FT8 QSOs |
| F3 | JO81: land 100% → eligible (threshold 50%); activity 4 stations / 16 FT8 QSOs |
| G3 | JO91: land 100% → eligible (threshold 50%); activity 6 stations / 72 FT8 QSOs |
| H3 | KO01: land 100% → eligible (threshold 50%); activity 7 stations / 73 FT8 QSOs |
| I3 | KO11: land 100% → eligible (threshold 50%); activity 5 stations / 21 FT8 QSOs |
| J3 | KO21: land 100% → eligible (threshold 50%); activity 5 stations / 8 FT8 QSOs |
| A4 | JO30: land 100% → eligible (threshold 50%); activity 11 stations / 68 FT8 QSOs |
| B4 | JO40: land 100% → eligible (threshold 50%); activity 11 stations / 67 FT8 QSOs |
| C4 | JO50: land 100% → eligible (threshold 50%); activity 8 stations / 35 FT8 QSOs |
| D4 | JO60: land 100% → eligible (threshold 50%); activity 8 stations / 29 FT8 QSOs |
| E4 | JO70: land 100% → eligible (threshold 50%); activity 9 stations / 60 FT8 QSOs |
| F4 | JO80: land 100% → eligible (threshold 50%); activity 13 stations / 75 FT8 QSOs |
| G4 | JO90: land 100% → eligible (threshold 50%); activity 13 stations / 209 FT8 QSOs |
| H4 | KO00: land 100% → eligible (threshold 50%); activity 10 stations / 126 FT8 QSOs |
| I4 | KO10: land 100% → eligible (threshold 50%); activity 2 stations / 8 FT8 QSOs |
| J4 | KO20: land 100% → eligible (threshold 50%); activity 0 stations / 0 FT8 QSOs |
| A5 | JN39: land 100% → eligible (threshold 50%); activity 9 stations / 44 FT8 QSOs |
| B5 | JN49: land 100% → eligible (threshold 50%); activity 13 stations / 65 FT8 QSOs |
| C5 | JN59: land 100% → eligible (threshold 50%); activity 7 stations / 30 FT8 QSOs |
| D5 | JN69: land 100% → eligible (threshold 50%); activity 8 stations / 22 FT8 QSOs |
| E5 | JN79: land 100% → eligible (threshold 50%); activity 9 stations / 42 FT8 QSOs |
| F5 | JN89: land 100% → eligible (threshold 50%); activity 12 stations / 59 FT8 QSOs |
| G5 | JN99: land 100% → eligible (threshold 50%); activity 7 stations / 48 FT8 QSOs |
| H5 | KN09: land 100% → eligible (threshold 50%); activity 6 stations / 86 FT8 QSOs |
| I5 | KN19: land 100% → eligible (threshold 50%); activity 5 stations / 15 FT8 QSOs |
| J5 | KN29: land 100% → eligible (threshold 50%); activity 9 stations / 47 FT8 QSOs |
| A6 | JN38: land 100% → eligible (threshold 50%); activity 5 stations / 32 FT8 QSOs |
| B6 | JN48: land 100% → eligible (threshold 50%); activity 10 stations / 39 FT8 QSOs |
| C6 | JN58: land 100% → eligible (threshold 50%); activity 11 stations / 57 FT8 QSOs |
| D6 | JN68: land 100% → eligible (threshold 50%); activity 14 stations / 52 FT8 QSOs |
| E6 | JN78: land 100% → eligible (threshold 50%); activity 10 stations / 16 FT8 QSOs |
| F6 | JN88: land 100% → eligible (threshold 50%); activity 13 stations / 54 FT8 QSOs |
| G6 | JN98: land 100% → eligible (threshold 50%); activity 8 stations / 22 FT8 QSOs |
| H6 | KN08: land 100% → eligible (threshold 50%); activity 4 stations / 15 FT8 QSOs |
| I6 | KN18: land 100% → eligible (threshold 50%); activity 2 stations / 3 FT8 QSOs |
| J6 | KN28: land 100% → eligible (threshold 50%); activity 11 stations / 49 FT8 QSOs |
| A7 | JN37: land 100% → eligible (threshold 50%); activity 8 stations / 59 FT8 QSOs |
| B7 | JN47: land 97% → eligible (threshold 50%); activity 13 stations / 288 FT8 QSOs |
| C7 | JN57: land 100% → eligible (threshold 50%); activity 10 stations / 27 FT8 QSOs |
| D7 | JN67: land 100% → eligible (threshold 50%); activity 6 stations / 11 FT8 QSOs |
| E7 | JN77: land 100% → eligible (threshold 50%); activity 10 stations / 20 FT8 QSOs |
| F7 | JN87: land 100% → eligible (threshold 50%); activity 11 stations / 36 FT8 QSOs |
| G7 | JN97: land 100% → eligible (threshold 50%); activity 14 stations / 77 FT8 QSOs |
| H7 | KN07: land 100% → eligible (threshold 50%); activity 6 stations / 18 FT8 QSOs |
| I7 | KN17: land 100% → eligible (threshold 50%); activity 3 stations / 4 FT8 QSOs |
| J7 | KN27: land 100% → eligible (threshold 50%); activity 1 stations / 1 FT8 QSOs |
| A8 | JN36: land 97% → eligible (threshold 50%); activity 12 stations / 60 FT8 QSOs |
| B8 | JN46: land 100% → eligible (threshold 50%); activity 8 stations / 106 FT8 QSOs |
| C8 | JN56: land 100% → eligible (threshold 50%); activity 9 stations / 39 FT8 QSOs |
| D8 | JN66: land 100% → eligible (threshold 50%); activity 6 stations / 23 FT8 QSOs |
| E8 | JN76: land 100% → eligible (threshold 50%); activity 13 stations / 104 FT8 QSOs |
| F8 | JN86: land 98% → eligible (threshold 50%); activity 13 stations / 91 FT8 QSOs |
| G8 | JN96: land 100% → eligible (threshold 50%); activity 9 stations / 20 FT8 QSOs |
| H8 | KN06: land 100% → eligible (threshold 50%); activity 8 stations / 41 FT8 QSOs |
| I8 | KN16: land 100% → eligible (threshold 50%); activity 5 stations / 8 FT8 QSOs |
| J8 | KN26: land 100% → eligible (threshold 50%); activity 2 stations / 6 FT8 QSOs |
| A9 | JN35: land 100% → eligible (threshold 50%); activity 8 stations / 28 FT8 QSOs |
| B9 | JN45: land 99% → eligible (threshold 50%); activity 13 stations / 107 FT8 QSOs |
| C9 | JN55: land 98% → eligible (threshold 50%); activity 8 stations / 63 FT8 QSOs |
| D9 | JN65: land 57% → eligible (threshold 50%); activity 12 stations / 90 FT8 QSOs |
| E9 | JN75: land 94% → eligible (threshold 50%); activity 13 stations / 209 FT8 QSOs |
| F9 | JN85: land 100% → eligible (threshold 50%); activity 9 stations / 36 FT8 QSOs |
| G9 | JN95: land 100% → eligible (threshold 50%); activity 9 stations / 53 FT8 QSOs |
| H9 | KN05: land 100% → eligible (threshold 50%); activity 7 stations / 45 FT8 QSOs |
| I9 | KN15: land 100% → eligible (threshold 50%); activity 4 stations / 7 FT8 QSOs |
| J9 | KN25: land 100% → eligible (threshold 50%); activity 8 stations / 16 FT8 QSOs |
| A10 | JN34: land 100% → eligible (threshold 50%); activity 3 stations / 5 FT8 QSOs |
| B10 | JN44: land 77% → eligible (threshold 50%); activity 9 stations / 51 FT8 QSOs |
| C10 | JN54: land 100% → eligible (threshold 50%); activity 13 stations / 191 FT8 QSOs |
| D10 | JN64: land 21% → blocked (threshold 50%); activity 9 stations / 42 FT8 QSOs |
| E10 | JN74: land 51% → eligible (threshold 50%); activity 3 stations / 6 FT8 QSOs |
| F10 | JN84: land 100% → eligible (threshold 50%); activity 8 stations / 17 FT8 QSOs |
| G10 | JN94: land 100% → eligible (threshold 50%); activity 10 stations / 37 FT8 QSOs |
| H10 | KN04: land 100% → eligible (threshold 50%); activity 13 stations / 32 FT8 QSOs |
| I10 | KN14: land 100% → eligible (threshold 50%); activity 4 stations / 5 FT8 QSOs |
| J10 | KN24: land 100% → eligible (threshold 50%); activity 2 stations / 5 FT8 QSOs |
