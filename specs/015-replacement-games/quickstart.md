# Quickstart: validating replacement games

Prerequisites: `npm ci`, a local installation (`npm run setup` once), and the dev server (`npm run dev`).

## 1. Migration is safe

```text
npm run test:integration -- migration-0005
```

Expect: row counts and contents of every table unchanged after 0005, `PRAGMA foreign_key_check` empty, `2026-12b` insertable, `2026-12j` and `2026-13x` refused (research R2).

## 2. Replace a running game locally

Seed a month with contacts on both sides of a fixed moment (`npm run fixtures`, or upload a test ADIF), then:

```text
npm run admin -- game replace 2026-12 --armour 2 --dry-run
npm run admin -- game replace 2026-12 --armour 2 --confirm 2026-12
npm run admin -- game list
npm run admin -- game inspect 2026-12b
npm run admin -- game verify --all
```

Expect:
- `game list`: `2026-12` completed with `endsAt` at the replacement moment; `2026-12b` active to `2027-01-01T00:00:00Z`.
- `inspect 2026-12b`: rules identical to `2026-12` except `"armour": 2` and new version stamps; a new fleet commitment.
- `verify --all`: every game matches its replay.
- Running `game replace 2026-12` again: refused with `GAME_NOT_ACTIVE`.
- `game replace 2026-12b --hit-mode shared --armour 2 --dry-run`: refused with `INVALID_RULES`.

## 3. Players' view

Open the site:
- The board shows "December 2026 (game 2)" with armour damage marks (`0/2`) and a note that it replaced the earlier December 2026 game on the replacement date.
- History lists both December games; the first says it ended early.
- Uploading a log covering the whole month: the preview counts the contacts before the replacement as "before this game started"; only later ones become shots.

## 4. Automated suites

```text
npm run typecheck && npm run lint && npm test && npm run test:e2e
```

## 5. Production first use (December 2026)

Only with the account owner's go-ahead, after deployment:

```text
npm run backup
npm run admin -- --env remote game replace 2026-12 --hit-mode individual --armour 2 --dry-run
npm run admin -- --env remote game replace 2026-12 --hit-mode individual --armour 2
npm run admin -- --env remote game verify --all
```

2026-12 is a first-come-first-served (shared) month, so `--hit-mode individual` is needed: the
replacement otherwise inherits shared mode, which cannot take armour (the command refuses it).
