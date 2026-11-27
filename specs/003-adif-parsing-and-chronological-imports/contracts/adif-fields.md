# Contract: ADIF Input and Field Mapping

## Accepted files

`.adi` / `.adif` (case-insensitive), ≤ 50 MB, ADIF ADI format (ADX/XML not supported). UTF-8, ASCII
or Latin-1-compatible bytes; leading UTF-8 BOM ignored.

## Grammar handled (`packages/adif-parser`)

```text
file    := [header] record*
header  := (any text not starting with '<') ... '<EOH>'     ; present iff first non-BOM byte ≠ '<'
record  := field* '<EOR>'
field   := '<' NAME ':' LENGTH [':' TYPE] '>' DATA(LENGTH)
NAME    := [A-Za-z0-9_]+         (case-insensitive; stored upper-case)
LENGTH  := [0-9]{1,7}            (UTF-8 bytes; character fallback per spec FR-304)
TYPE    := single letter or ADIF type indicator (ignored)
EOR/EOH := '<EOR>' | '<eor>' | '<EOR:0>' …  (case-insensitive, optional length/type)
```

Text between fields (whitespace, line breaks, comments) is ignored.

## Field mapping (record → `ImportRecord` / `RawQso`)

| ADIF field | Property | Required to send | Use |
|---|---|---|---|
| CALL | `call` | yes | worked callsign |
| STATION_CALLSIGN | `stationCallsign` | no | station identity (1st choice) |
| OPERATOR | `operator` | no | station identity (2nd choice) |
| QSO_DATE | `qsoDate` | yes | UTC date `YYYYMMDD` |
| TIME_ON | `timeOn` | yes | UTC time `HHMM` or `HHMMSS` (HHMM ⇒ :00) |
| MODE | `mode` | yes | FT8 rule |
| SUBMODE | `submode` | no | FT8 rule (`MFSK`+`FT8`) |
| BAND | `band` | no* | band |
| FREQ | `freq` | no* | band fallback (MHz) |
| GRIDSQUARE | `gridsquare` | no | **contacted** station locator (shot square) |

\* at least one of BAND/FREQ must yield a supported band, otherwise `INVALID_BAND`.

**Never used**: `MY_GRIDSQUARE`, `MY_GRIDSQUARE_EXT`, `GRIDSQUARE_EXT`, `QSO_DATE_OFF`, `TIME_OFF`,
`NAME`, `QTH`, `COMMENT`, `NOTES`, and every other field (ignored; names counted as unknown/unused).
Values are trimmed; each sent value ≤ 64 characters (longer → record invalid, `VALIDATION_FAILED` at
server if sent).

## Issue codes (browser)

| Code | Severity | Effect |
|---|---|---|
| MALFORMED_TAG | error | tag skipped; resync at next `<` |
| INVALID_LENGTH | error | tag skipped; resync |
| TRUNCATED_RECORD | error | record discarded |
| DUPLICATE_FIELD | warning | first value kept |
| LENGTH_UNITS_CHARACTERS | warning | character lengths used for the field |
| MISSING_REQUIRED_FIELD | error | record not sendable (CALL/QSO_DATE/TIME_ON/MODE missing) |
| UNKNOWN_FIELDS | info | count only |

## Client-side file errors

`UNSUPPORTED_FILE_TYPE` (extension), `FILE_TOO_LARGE` (> 50 MB), `NO_RECORDS` (0 records parsed).
