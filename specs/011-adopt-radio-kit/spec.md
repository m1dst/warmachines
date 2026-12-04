# Feature Specification: Adopt radio-kit (shared foundations)

**Feature Branch**: `011-adopt-radio-kit`

**Created**: 2026-12-04

**Status**: In progress

**Input**: Product owner, 2026-12-04: move War Machines onto radio-kit, the shared kit extracted
from War Machines for War Machines and Worked All, approving changes to this repository. The
cross-repository plan of record is Worked All's feature 017 (`WorkedAll/specs/017-war-machines-on-kit/`);
this spec restates it for War Machines.

## Clarifications

### Session 2026-12-04

- Q: Must backups taken before the change still restore? → A: No. War Machines isn't in
  production yet. Backups use the kit's layout from the switch onwards (D3).
- Q: How are differences between the kit and War Machines settled? → A: Each goes to the owner,
  who may accept the kit's behaviour. Until then War Machines' behaviour is kept.
- Q: Which upload API? → A: The kit's import protocol (D4).
- Q: Which wording for the "quota exceeded" and "upload too large" hints? → A: The kit's (D5).

## What changes

War Machines stops carrying its own copies of the foundations radio-kit holds:
- reading ADIF logs; tidying callsigns, bands, modes, times and locators; deciding whose contact
  a QSO is; contact fingerprints; seeded random numbers (stage 1);
- the Worker's routes, errors and security headers; access keys, sessions, recovery and rate
  limits under War Machines' frozen identity; the import batch protocol; the web client's API,
  router, remembered key and key dialog (stage 2);
- the organiser's tools: setup, deploy, doctor, backup, restore and the CI checks (stage 3).

The game itself (engine, fleets, scoring, board, pages) stays War Machines' own.

## Requirements

Restated from Worked All 017 (FR numbers kept):

- **FR-001–FR-005**: War Machines uses the kit for the foundations above, removing its copies.
  Its product identity (key prefix `WM`, crypto domain `war-machines`, cookie `__Host-wm_session`,
  salt root `war-machines`, folder `.wm`, storage prefix `wm.`) is frozen, so every existing key,
  recovery code and session keeps working.
- **FR-003a**: The web API stays under `/api/v1` with the same paths, codes and statuses, except
  the accepted differences D4 and D5. The import contract is
  [contracts/import-api.md](contracts/import-api.md) (ADR-0020).
- **FR-006**: Every difference between the kit and War Machines goes to the owner (table below).
- **FR-007–FR-009**: Characterisation snapshots captured at `048f1ea` (`scripts/test/__characterisation__/`)
  are reproduced exactly, apart from the accepted differences.
- **FR-010**: The full checks (`npm run ci:local`) pass after each stage. Tests change only in
  imports, the accepted differences, or by moving with code that moved to the kit.
- **FR-011**: Three stages, reverted latest first, with no data migration.
- **FR-013**: The kit is linked as `file:../radio-kit` until the owner releases it.
- **FR-014**: Nothing is pushed, tagged, merged or deployed without the owner.

## Accepted differences

| ID | Difference | Effect on War Machines |
|---|---|---|
| D1 | Special-event callsigns with longer suffixes accepted (LY100RADIO, 4UNR) | contacts with such stations, refused today as `INVALID_CALL`, count as shots from the switch onwards |
| D2 | A logged `RR73` locator is treated as none | it was an off-board square, so no score changes; the contact's explanation says "no locator" instead |
| D3 | The kit's backup layout (magic `WMBAK2`) | backups taken before the switch don't restore; take a fresh backup straight after the switch |
| D4 | The kit's import protocol: `scopes`, `{ index, code }`, no per-game `results[]` | the upload page reads the new scores from `GET /me/games/:id` afterwards; players see the same results |
| D5 | The kit's generic hints for `QUOTA_EXCEEDED` and `PAYLOAD_TOO_LARGE` | two messages are slightly less specific |
| D6 | Import tokens start `imp-` | none |
| D7 | The kit claims the import row first, and counts a batch only once | concurrent first batches no longer risk a foreign-key failure or a double count |
| D8 | Upload records may carry Worked All's optional fields (each at most 32 characters) | the page never sends them and they're ignored; a hand-made request with them is accepted instead of refused as `MALFORMED_RECORD` (since stage 1) |
| D9 | The kit's wording for `IMPORT_CONFLICT` and the batch-field `VALIDATION_FAILED` messages | codes and statuses unchanged; rarely seen |
| D10 | A Worked All key's refusal (`INVALID_CREDENTIALS`) carries `details: { wrongProduct: true }` | the page ignores it |
| D11 | The kit's key dialog: two phrases change; focus moves in on open and back on close | an accessibility improvement |
| D12 | Upload retries after 2, 4 and 8 s with no retry notice | slightly longer waits during a connection problem |
| D13 | Backup files are named `wm-<env>-<database>-<time>`; the manifest is the kit's (`war-machines-backup/2`) with row counts for every table | scripts that pick backups by the old name pattern need the new one |
| D14 | A restore refuses a backup made by a newer version, and applies later migrations itself | no half-restored database from a newer backup; no separate deploy needed to migrate |
| D15 | A Cloudflare account id must be 32 hexadecimal characters | a mistyped id fails at render time instead of at deploy |
| D16 | A restore needs the manifest next to the backup; `--json` prints the kit's restore report | a backup copied without its manifest can't be restored; scripts reading `--json` see new fields |
| D17 | Cloudflare failures read "<step> failed (wrangler exit N)"; a build id without a git commit is `local-<minute>` (was `nogit-…`) | still reported as `WRANGLER_FAILED`/`NOT_AUTHENTICATED` with the same exit code; CI build ids unchanged |
| D18 | The rollback-note rule also accepts a "Rollback: …" line or a Rollback heading at any level, with the kit's message | a pull request passes with either form |
| D19 | Portability and migration checks use the kit's rules: renamed rules, any workers.dev host flagged, `github_pat_` tokens caught; with a base, the destructive rule checks only new migrations | stricter on hosts and tokens; this repository still passes |

## Rollback

Revert the stages latest first: stage 3, then 2, then 1. Each revert is one step, and the full
checks pass after each (recorded below once proven). There is no data migration: no table, column
or index changes in any stage. After reverting stage 3, backups taken with the kit's layout don't
restore with the old tools, so take a fresh backup after reverting too.

**Rollback proof** (Worked All 017 T025, 2026-12-04, in a throwaway worktree from `20d0e82`):

| Reverted | `npm run ci:local -- --skip-docker` |
|---|---|
| stage 3 (`20d0e82`) | all steps pass (the rollback-note step is PR-only and skipped) |
| stages 3 and 2 (`7bcc063`) | all steps pass |
| stages 3, 2 and 1 (`ad3a9c6`; `npm ci` again, the kit no longer installed) | all steps pass |

The rollback-note check was also run with a draft PR description containing this Rollback
section: it passes for the branch's 40 infrastructure changes, and fails without the section.

## Owner steps

Nothing below has been done; each needs the owner. Checked 2026-12-04 (Worked All 017 T026): the
branch's commits are local only, nothing is tagged, and no deploy ran except `npm run deploy:dry-run`.

1. Release the kit: in `radio-kit`, `npm run release:check`, decide whether 0.1.0 includes the
   changelog's "Unreleased" entries (or tag 0.1.0 at its prepared commit and release the rest as
   0.2.0), then tag and push the tag.
2. Point War Machines at the release: `"@sdarc/radio-kit": "github:m1dst/radio-kit#v0.1.0"`,
   `npm install`, with a read token for the private repository in CI's secrets.
3. Make the kit-pin check strict in War Machines' hosted CI: `npm run check:kit-pin -- --strict`
   (it runs in local mode since Worked All 018), and replace the radio-kit checkout steps
   (docs/CI_SETUP.md#radio-kit).
4. Push `011-adopt-radio-kit`, open the PR with this Rollback section, and merge when green.
5. Deploy in a quiet week, not near a month's end or its grace period.
6. Take a fresh backup straight after the deploy (D3).
7. Compare players, scores and leaderboards before and after the deploy (Worked All 001 T090).
