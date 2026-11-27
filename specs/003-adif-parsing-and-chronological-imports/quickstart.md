# Quickstart: ADIF Parsing and Chronological Imports

## Prerequisites

Node 22, `npm ci`; features 001 (shared normalisers, engine) and 004 (sessions) available;
`migrations/0001_initial.sql` applied to the local D1 (`npm run dev` does this).

## Parser

```bash
npm test -w packages/adif-parser                       # tokenizer, unicode, malformed, corpus, fuzz
npm test -w packages/adif-parser -- --run test/fuzz    # 10,000 mutated inputs (SC-303)
npx tsx -e "import {parseAdif} from './packages/adif-parser/src/index.ts';import {readFileSync} from 'node:fs';
const r=parseAdif(readFileSync('tests/fixtures/adif/utf8-names.adi'));console.log(r.stats,r.issueCounts);"
```

## Upload modules (browser, pure)

```bash
npm test -w apps/web -- --run src/features/upload      # classify (earliest N), batching, importClient, messages
```

## Server integration (Workers runtime + local D1)

```bash
npm run test:integration -- imports                    # all imports*.test.ts
```

Covers: accept/reject reasons, idempotent re-send, out-of-order equality, replace, concurrency guard,
every error code, no raw data stored/logged.

## End-to-end

```bash
npm run dev                  # local Worker + assets + local D1
npm run test:e2e -- upload   # Playwright: drag & drop, preview, submit, re-upload, session-expiry resume
```

## Manual check

1. `npm run dev`, open the printed URL, register a test callsign (004 flow).
2. Drop `tests/fixtures/adif/wsjtx.adi` → preview shows per-month FT8 counts and potential shots.
3. Submit → summary shows inserted N; submit again → inserted 0, duplicates N.
4. Choose *Replace* with `tests/fixtures/adif/wsjtx-corrected.adi` → confirm dialog shows months; after
   completion only corrected contacts remain (`GET /api/v1/me/qsos`).
