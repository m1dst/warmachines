# ADR-0020: Adopt radio-kit for the shared foundations

- **Status:** Accepted
- **Date:** 2026-12-04
- **Features:** [011-adopt-radio-kit](../../specs/011-adopt-radio-kit/spec.md)
- **Supersedes in part:** [ADR-0011](0011-import-batch-protocol.md) (the import wire format only)

## Context
War Machines and Worked All need the same foundations: reading ADIF logs, tidying callsigns,
bands, modes, times and locators, deciding whose contact a QSO is, access keys and sessions, the
Worker's routes and errors, the import batch protocol, the organiser's tools, and seeded random
numbers. radio-kit (`@sdarc/radio-kit`) was extracted from War Machines to hold one copy of them.
Worked All has used it since; War Machines still carried its own copies, which had begun to drift.

## Decision
War Machines uses radio-kit and removes its own copies, in three stages, each revertible latest
first (spec 011):
1. log reading, normalisation, station resolution, fingerprints and seeded random numbers;
2. the Worker's routes, errors, security headers and request handling; access keys, sessions,
   recovery and rate limits under War Machines' frozen identity (`apps/worker/src/identity.ts`);
   the import batch protocol; the web client's API, router, remembered key and key dialog;
3. the organiser's tools.

The kit is linked as `file:../radio-kit` until its owner releases a tagged version. War Machines'
own code (the game engine, scoring, boards, the game's pages, its error codes `GAME_NOT_OPEN` and
`GAME_COMPLETED`, and its mode and band rules) stays in War Machines.

**The import wire format is radio-kit's**, within `/api/v1`, by the owner's decision: a replace
names its months as `scopes`; refusals carry a `code`; a batch's response carries no per-game
results (the upload page reads them from `GET /me/games/:id`). ADR-0011's semantics are unchanged:
idempotent batches, any order, replace applied once when the last batch arrives. War Machines isn't
in production and its own page is the only client, shipped in the same deploy, so the contract
changes within v1 (`specs/011-adopt-radio-kit/contracts/import-api.md`).

**Accepted differences** (each put to the owner; spec 011's table has their effects):
D1 special-event callsigns accepted; D2 a logged "RR73" is no locator; D3 the kit's backup layout;
D4 the kit's import wire format; D5 the kit's generic hints for `QUOTA_EXCEEDED` and
`PAYLOAD_TOO_LARGE`; D6 `imp-` upload tokens; D7 the kit claims the import row first and counts a
batch once; D8 records may carry the shared format's optional fields (ignored); D9 the kit's wording
for `IMPORT_CONFLICT` and batch-field validation; D10 a Worked All key's refusal says so in its
details; D11 the kit's key dialog (wording; focus in and back); D12 the kit's upload retries
(2, 4 and 8 s; no retry notice); D13 the kit's backup naming and manifest; D14 a restore refuses a
newer backup and applies later migrations; D15 a Cloudflare account id is 32 hex characters; D16 a
restore needs the manifest, and `--json` gives the kit's report; D17 the kit's Cloudflare error
wording and `local` build-id fallback; D18 the kit's rollback-note rule; D19 the kit's portability
and migration check rules.

## Alternatives
- **Keep War Machines' copies.** Two copies drift, and every fix is made twice.
- **Keep War Machines' wire format with an adapter.** Declined by the owner: it keeps a second
  protocol alive for one client.
- **A new API version (`/api/v2`).** Not needed before production, with one client.

## Consequences
- War Machines depends on radio-kit; its hosted CI can install it only once the kit is released.
  Until then `npm run ci:local` is the check.
- Characterisation snapshots (`scripts/test/__characterisation__/`) pin War Machines' behaviour at
  `048f1ea`; the kit carries a copy and proves it reproduces them, apart from the accepted D1 and D2.
- Rollback: revert the stages latest first; there is no data migration.
