# ADR-0003: Parse ADIF in the browser

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [003-adif-parsing-and-chronological-imports](../../specs/003-adif-parsing-and-chronological-imports/spec.md)

## Context
Real logs are multi-megabyte (the club's sample includes single files of about 10,000 QSOs).
The Worker has a 10 ms CPU budget per request. Parsing and filtering a full log server-side would
exceed it and waste D1 writes on irrelevant historical contacts.

## Decision
`packages/adif-parser` (pure TypeScript, no dependencies) runs in the browser and parses
length-delimited fields by **UTF-8 byte length**. The client keeps only FT8 QSOs from open game
months, capped to the earliest `qsoAllowance` per month, and sends compact records in bounded
batches. The server re-validates every record with the same `packages/shared` normalisers. The
browser is a performance measure, not a trust boundary.

## Alternatives
- **Server-side parsing**: CPU limit, large request bodies, storage of raw files.
- **Upload the raw file to R2 and process asynchronously**: extra products (R2, Queues) and
  complexity.

## Consequences
- The simulator and tests reuse the same parser.
- Raw ADIF text never reaches the server; the server sees only typed records.
- Users get an instant local preview before anything is uploaded.
