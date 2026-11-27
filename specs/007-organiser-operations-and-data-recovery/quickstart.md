# Quickstart: Organiser Operations and Data Recovery (validation guide)

All scenarios run against the **local** environment (C-21). Commands: [contracts/admin-cli.md](contracts/admin-cli.md),
[contracts/backup-restore-cli.md](contracts/backup-restore-cli.md).

## Prerequisites

- Node ≥ 22, `npm ci` done.
- Local stack initialised: `npm run dev -- --no-serve` (feature 008: generates `wrangler.dev.jsonc`, `.dev.vars`, applies migrations, seeds settings) — or the test helper used by `tests/integration/ops/`.
- Load synthetic data: `npx wrangler d1 execute DB --local --config wrangler.dev.jsonc --file tests/fixtures/ops/seed.sql` (players `Q0AAA`…`Q0AAE`, fixture keys documented in the fixture header, game `2026-10` completed, `2026-11` active).

## Scenario A — backup and restore round trip (US1)

```bash
npm run admin -- status
npm run backup -- --env local                     # expect WARNING (plaintext) + manifest path
WM_BACKUP_PASSPHRASE='correct horse battery' npm run backup -- --env local --encrypt
npm run backup -- --verify backups/<file>.wmbak   # exit 0
mkdir -p .wrangler/restore-test
npm run restore -- backups/<file>.wmbak --env local --persist-to .wrangler/restore-test   # migrate-less empty target
# type the database name when prompted → expect "verification: all tables match", exit 0
npm run admin -- --env local --persist-to .wrangler/restore-test game replay-verify --all  # exit 0
npm run restore -- backups/<file>.wmbak --env local                                       # has-data → exit 3
```

Expected: counts in the restore report equal manifest `rowCounts`; a wrong passphrase gives `BACKUP_DECRYPT_FAILED` before any change.

## Scenario B — lost key (US2)

```bash
npm run admin -- recovery issue Q0AAB      # code shown once, sessions revoked count printed
npm run admin -- audit list --event recovery   # event present, no code in details
```
Redeem the code in the local SPA at `/recover` (feature 004) → new key shown; leaderboard for `2026-11` unchanged.

## Scenario C — registration control (US3)

```bash
npm run admin -- registration mode allowlist
npm run admin -- allowlist add Q0ZZZ
npm run admin -- alias add Q0AAA Q0AAB      # exit 3 ALIAS_CONFLICT (Q0AAB is a player)
```

## Scenario D — integrity (US4)

```bash
npx wrangler d1 execute DB --local --config wrangler.dev.jsonc --command "UPDATE game_results SET score=score+1 WHERE game_id='2026-11' AND player_id=1"
npm run admin -- game replay-verify 2026-11   # exit 1, one difference (score)
npm run admin -- game rebuild 2026-11
npm run admin -- game replay-verify 2026-11   # exit 0
npm run admin -- game rebuild 2026-10         # exit 3 GAME_COMPLETED
npm run admin -- game finalise 2026-11        # exit 3 SUBMISSION_WINDOW_OPEN
```

## Scenario E — dispute and retention (US5, US6)

```bash
npm run admin -- dispute Q0AAA 2026-11                    # final cumulative score == stored, match: true
npm run admin -- settings set registration_mode maybe     # exit 2 INVALID_SETTING
npm run admin -- retention apply                          # dry run counts
```

## Automated

`npm test -- tests/unit/scripts/ops tests/integration/ops` — includes the full restore test (FR-732).
