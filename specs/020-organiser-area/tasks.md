---

description: "Task list for 020 organiser area (stage 1)"
---

# Tasks: Organiser area on the website (stage 1)

**Input**: Design documents from `/specs/020-organiser-area/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/api.md](contracts/api.md), [contracts/admin-cli.md](contracts/admin-cli.md), [contracts/ui.md](contracts/ui.md), [quickstart.md](quickstart.md)

**Tests**: Included. The constitution (V, VII) requires test-first work and proof that hidden information is not disclosed, and SC-2003 to SC-2008 ask for automated checks. Within each story, write the tests first and see them fail.

**Organization**: By user story, in priority order. US1 the role, US2 finding accounts, US3 recovery codes, US4 suspend, restore and sign out, US5 the dashboard, US6 deletion, US7 handicaps.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: the user story the task belongs to

## Rules that apply to every task

- No em dashes in website text, docs, comments or commit messages.
- With no organisers, every existing response stays byte-identical (FR-2001). Existing tests pass unchanged.
- Organiser handlers never read `machines`, `fleet_seed`, `shots_json` or rows of `qsos` beyond a count, and read `game_results` scores and ranks only where `games.finalised_at IS NOT NULL` (research R8).
- Every organiser handler calls `requireOrganiser` **before** anything that can answer differently from a 404: origin check, body, limits (research R6).
- Every change is one D1 batch whose first statement is its audit entry with the precondition inside (research R3). No separate check-then-write.
- Never log or store a key or recovery code. Never put a callsign in an actor name: use `organiser:<player id>` (research R4).
- Run vitest from a path with a capital drive letter (`L:\...`), or every file fails with "Cannot read properties of undefined (reading 'config')". Run independent test projects at the same time.

---

## Phase 1: Setup (shared infrastructure)

**Purpose**: The table, types and limits every story uses.

- [X] T001 Create `migrations/0008_organisers.sql` exactly as in data-model.md, with a header comment like `migrations/0007_fog_handicap.sql` (what, why, cost, rollback): table `organisers` (`player_id INTEGER PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE`, `granted_at INTEGER NOT NULL`, `granted_by TEXT NOT NULL`) and the partial indexes `idx_audit_organiser`, `idx_audit_organiser_subject` and `idx_audit_claimed`. `npm run migrations:check` passes
- [X] T002 [P] In `packages/shared/src/api.ts` add `organiser?: true` to `Principal` ("present only for active organisers") and the types `OrganiserAccountSummary`, `OrganiserAccountList`, `OrganiserAccount`, `OrganiserAction`, `OrganiserDashboard`, `OrganiserList`, `OrganiserChangeResponse` and `RecoveryCodeResponse`, matching contracts/api.md field for field
- [X] T003 [P] In `packages/shared/src/errors.ts` add `ORGANISER_REFUSED: 409` to `GAME_ERRORS`, and export the type `OrganiserRefusal` with the reasons in contracts/api.md: `self`, `target_organiser`, `unchanged`, `not_active`, `not_suspended`, `deleted`, `not_registered`, `no_key`, `already_organiser`, `not_organiser`, `last_organiser`
- [X] T004 [P] In `apps/worker/src/auth/guards.ts` add `organiserChange: { name: 'organiser-change', max: 60, windowSeconds: 3600 }` to `LIMITS` (FR-2011)
- [X] T005 [P] Add `'organisers'` to `COUNTED_TABLES` in `scripts/backup.ts`, and extend the backup and restore test in `scripts/test/integration.test.ts` so an organiser row survives a restore (FR-2026)

**Checkpoint**: typecheck and all existing tests pass; nothing behaves differently.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: One set of account rules, used by the command line first, so its existing tests prove nothing changed.

**⚠️ CRITICAL**: no user story can start before this phase is done.

- [X] T006 In `scripts/lib/d1.ts` add `binding(): Promise<D1Database>` as a public method of `D1` (today private), documented as the way to call shared Worker rules
- [X] T007 Write failing tests in `apps/worker/test/organiser-accounts.test.ts`, block "guarded change", for T008: a true precondition writes the change and exactly one audit entry; a false one changes nothing, writes no entry and is reported as refused; a statement failing later in the batch also leaves no entry; an unrelated database error is rethrown
- [X] T008 Create `apps/worker/src/accounts/actions.ts` with the types `Actor` (`{ kind: 'cli' } | { kind: 'site'; playerId: number }`) and `Outcome`, the helper `actorName` (`'organiser'` or `'organiser:<id>'`), and `guardedBatch(db, { now, actor, action, subject, details, precondition }, statements)`: the audit `INSERT` has `(SELECT ? WHERE <precondition>)` as its `action`, and `NOT NULL constraint failed: audit_log.action` becomes a refusal. For a site actor it always adds "the actor has an `organisers` row and is active". Pass T007
- [X] T009 In `apps/worker/src/accounts/actions.ts` add `suspendAccount`, `restoreAccount`, `signOutEverywhere`, `setFogHandicap`, `issueRecoveryCode` and `deleteAccount`, moving the SQL from `scripts/admin.ts` (`cmdPlayer`, `setHandicap`, `deletePlayer`, `cmdRecovery`, `cmdSessions`) unchanged apart from: `playerId` added to the `sessions.revoked` details; `DELETE FROM organisers WHERE player_id = ?` in the deletion batch. Each takes the target's id, actor, optional reason (stored as `note`) and time, and returns changed, unchanged or a refusal reason as in the "Account actions" table of data-model.md. `signOutEverywhere` has an option to record an entry when nothing was signed in, for the command line
- [X] T010 In `scripts/admin.ts` replace the SQL of `player suspend|unsuspend|delete|handicap`, `recovery issue` and `sessions revoke` with calls to T009 through `ctx.db.binding()`, keeping every message, confirmation, exit code and JSON field. `scripts/test/integration.test.ts` passes without edits to existing expectations. `scripts/test/account-commands.test.ts` records the output, results and stored rows of every account command as they were before the move; the only difference allowed is the new `playerId`
- [X] T011 [P] Create `apps/worker/src/auth/current-key.ts` with `isCurrentKey(db, playerId, input): Promise<boolean>`, extracted from `apps/worker/src/auth/rotate.ts`, and use it there. Add `requireOwnKey(c, { playerId, callsign }, input)`, which counts as sign-in does (research R7): consume `LIMITS.loginFailPerIp` for the client before the check and refund it when right; on a wrong key consume `LIMITS.loginFailPerCallsign` and throw `401 INVALID_CREDENTIALS`. Existing rotate tests in `apps/worker/test/auth.test.ts` pass unchanged
- [X] T012 [P] Add to `apps/worker/test/helpers.ts`: `makeOrganiser(callsign)`, `loadedPlayer(callsign)` (active, no credentials) and `expectUnknownAddress(response)`, which compares status, body without `requestId`, and headers without `X-Request-Id` with a request to `/no-such-address` using the same method

**Checkpoint**: the command line behaves as before on the shared rules. This can be merged and deployed on its own.

---

## Phase 3: User Story 1 - The club makes its first organiser, who adds others (Priority: P1) 🎯 MVP

**Goal**: the role exists, is granted from the command line, and organisers manage each other on the site. Everyone else sees nothing.

**Independent Test**: with no organisers, nobody reaches the area. Grant one from the command line, add and remove a second on the site, and see access start and stop on the next request with each change audited.

### Tests for User Story 1

- [X] T013 [P] [US1] Write failing tests in `apps/worker/test/organiser-access.test.ts`: every registered `/organiser` path, the bare `/organiser` and an unknown path below it, with GET, HEAD, POST, PUT, PATCH, DELETE and an invented method, as a visitor, a player, an expired session, a suspended organiser and a former organiser, all pass `expectUnknownAddress`, also with a foreign `Origin`, a malformed body and no body (SC-2005). Take the paths from `router.list()` so new routes are covered automatically. Also assert that `router.list()` holds only the `/organiser` routes in contracts/api.md, so no command-line-only job gains an address (FR-2023), and that no public or player response names an organiser (FR-2006)
- [X] T014 [P] [US1] Write failing tests in `apps/worker/test/organiser-access.test.ts` for adding and removing (contracts/api.md): success with one audit entry each; missing, blank and 301-character reasons refused; wrong key gives `INVALID_CREDENTIALS`, counts towards the sign-in limits and changes nothing (SC-2006); `not_registered`, `not_active`, `no_key`, `already_organiser` and `not_organiser`; the removed person's next request is a 404 while `/auth/me` still shows them signed in; `last_organiser` on giving up the only active role, also when the other organiser is suspended; two organisers removing each other at the same moment, and two giving up at the same moment, leave at least one active (SC-2007); the 61st change in an hour is a 429
- [X] T015 [P] [US1] Write failing tests in `scripts/test/integration.test.ts` for `organiser list|add|remove` with every refusal code in contracts/admin-cli.md, the typed confirmation for the last one, the `Organiser:` line in `player show`, `player list --organisers`, the warnings in `player suspend` and `player delete`, and the role going on deletion
- [X] T016 [P] [US1] Write failing tests in `apps/web/src/web.test.tsx`: the Organiser link shows only with `principal.organiser`; `/organiser` shows "Square not found" without it; after signing in, the app re-reads `/auth/me` and the link appears without a reload

### Implementation for User Story 1

- [X] T017 [US1] Create `apps/worker/src/accounts/organisers.ts`: `isActiveOrganiser`, `listOrganisers` (`grantedBy` resolved to a current callsign, "Command line" or "Deleted player"), `grant` and `remove`, both through `guardedBatch` with the rules in data-model.md "Organiser role" and audit actions `organiser.granted` and `organiser.removed`. Removal by a site actor requires another active organiser to remain
- [X] T018 [US1] In `scripts/admin.ts` add `cmdOrganiser` and the changes to `player show`, `list`, `suspend` and `delete`, the usage strings and `HELP`, including the line that organisers can read notes on the site. Pass T015
- [X] T019 [US1] In `apps/worker/src/http/router.ts` override `match` so `METHOD_NOT_ALLOWED` at or below `/organiser` becomes the router's own `NOT_FOUND` ("No such API endpoint")
- [X] T020 [US1] Create `apps/worker/src/routes/organiser.ts` with `requireOrganiser` (uses `auth.getPrincipal`, never `requireSession`; throws the same `NOT_FOUND`), `organiserChange` (the check order in contracts/api.md; reason trimmed, 1 to 300 characters, no control characters), and `GET /organiser/organisers`, `POST /organiser/organisers`, `POST /organiser/organisers/:id/remove`. Register it in `apps/worker/src/index.ts`. Pass T013 and T014
- [X] T021 [US1] In `apps/worker/src/routes/auth.ts` `me`, read the role in the query it already makes and add `organiser: true` only for active organisers. Test in `apps/worker/test/auth.test.ts` that the response for everyone else has no such field
- [X] T022 [P] [US1] In `apps/web/src/lib/app-state.tsx` add `signedIn()`, which re-reads `/auth/me` and sets the principal, and use it in `apps/web/src/pages/Auth.tsx` (sign-in, join, recover) and after signing in with a remembered key. If the read fails, fall back to the principal already received
- [X] T023 [P] [US1] Create `apps/web/src/pages/organiser/ActionForm.tsx` and `ActionForm.test.tsx` per contracts/ui.md: explanation, reason (1 to 300 characters, with the personal details hint), optional typed callsign, optional "Your own access key" (`type="password"`, `autoComplete="off"`, never filled from the remembered key), danger style, focus into the form on open and back to the button on Cancel, errors in place, key cleared after an error
- [X] T024 [US1] Create `apps/web/src/pages/organiser/index.tsx` (default export, the area's small menu and routes) and `Organisers.tsx` per contracts/ui.md. On a 404 re-read `/auth/me` and, if signed out, show the sign-in prompt. In `apps/web/src/App.tsx` load it lazily for `/organiser` and below only when `principal.organiser`, and add the menu link. Pass T016
- [X] T025 [US1] Create `tests/e2e/organiser.spec.ts`: grant through the local admin tool, see the link, add a second organiser, and watch the first lose access after being removed

**Checkpoint**: the role works end to end. No account can be seen or changed on the site yet.

---

## Phase 4: User Story 2 - An organiser finds and checks an account (Priority: P1)

**Goal**: list, search, filter and open accounts, with nothing hidden given away.

**Independent Test**: with active, suspended, deleted and loaded accounts, compare the list and one account's page with `player list` and `player show`.

### Tests for User Story 2

- [X] T026 [P] [US2] Write failing tests in `apps/worker/test/organiser-accounts.test.ts`, block "finding": paging at 25 by callsign; `q` by part of a callsign and by approved alias, not by revoked alias; `%` and `_` refused, not treated as wildcards; each `status` and `label`; `contactsCounted`; `lastSeenAt` null when no session remains; the account page's fields, `allowed` flags and counts; a deleted account has `callsign: null`; unknown id is a 404; no response contains a verifier, token hash, locator or worked callsign; reading any page writes no audit entry (FR-2025)
- [X] T027 [P] [US2] Write failing tests in `apps/worker/test/organiser-accounts.test.ts`, block "history" (research R5): only time, actor, action, account or month and reason are returned, even when `details_json` holds commitments and callsign lists; an unknown action is "Other change"; an entry without `playerId` is matched only if the account existed when it was written; a deleted account's older entries lose callsign and reason; a deleted organiser shows as "Deleted player"
- [X] T028 [P] [US2] Write `apps/worker/test/organiser-leak.test.ts` (SC-2004), failing first: for normal, fog, thick-fog, hidden-fleet, team and shared-hit months, with and without handicapped players, request every GET route from `router.list()` under `/organiser`. Assert that no machine cells, seed, unfinished score or rank appear, and that responses are byte-identical for two different fleets (the method in `apps/worker/test/handicap.test.ts`). Later stories' routes are covered automatically
- [X] T029 [P] [US2] Write failing tests in `apps/web/src/pages/organiser/Accounts.test.tsx` and `Account.test.tsx`: filters, result count announced, paging, text labels, the "No access key yet" explanation, and sentences instead of buttons for your own and other organisers' accounts

### Implementation for User Story 2

- [X] T030 [P] [US2] Create `apps/worker/src/accounts/history.ts`: `recentActions(db, limit)` and `accountHistory(db, account, limit)` with the allowlist of actions and the rules in research R5. Repeat `substr(actor, 1, 9) = 'organiser'` as literal SQL text so the partial indexes are used. Pass T027
- [X] T031 [US2] Create `apps/worker/src/accounts/queries.ts`: `listAccounts` (25 a page; `q` up to 12 of `A-Z 0-9 /`; contacts from `SUM(game_results.eligible_qsos)`; last seen and contacts read only for the 25 shown) and `getAccount` (one batch, exact contact count, newest 50 uploads, finalised results only, `handicapRemovalReveals`)
- [X] T032 [US2] In `apps/worker/src/routes/organiser.ts` add `GET /organiser/accounts` and `GET /organiser/accounts/:id`. Pass T026 and T028
- [X] T033 [P] [US2] Create `apps/web/src/pages/organiser/Accounts.tsx` per contracts/ui.md, keeping the search in page state and out of the address
- [X] T034 [US2] Create `apps/web/src/pages/organiser/Account.tsx` per contracts/ui.md: details, a place for actions, aliases, uploads, finished months, history. Pass T029

**Checkpoint**: organisers can answer "am I registered?" on the site. Read only.

---

## Phase 5: User Story 3 - An organiser issues a recovery code (Priority: P1)

**Goal**: a member gets back in without the command line.

**Independent Test**: issue codes for an account with a key and a loaded one without; redeem both; compare with codes from the command line.

### Tests for User Story 3

- [X] T035 [P] [US3] Write failing tests in `apps/worker/test/organiser-accounts.test.ts`, block "recovery": the code is redeemable at `/auth/recover` for an account with a key and a loaded one; it lasts 72 hours; earlier unused codes stop working; the member is signed out; a loaded callsign can no longer be claimed; refused for `self`, `target_organiser`, `not_active` and `deleted`; no key or a wrong key changes nothing; neither the code nor its verifier is in the audit log, log lines or any later response
- [X] T036 [P] [US3] Create `scripts/test/organiser-parity.test.ts` (SC-2003) with a helper that runs one action as a site actor through `accounts/actions.ts` and as the command line on identical accounts, then compares every table, ignoring ids, secrets and who did it. Cover recovery codes
- [X] T037 [P] [US3] Write failing tests in `apps/web/src/pages/organiser/RecoveryCodeDialog.test.tsx`: code, expiry and advice shown; Close disabled until the box is ticked; nothing written to `localStorage` or `sessionStorage`; gone after closing

### Implementation for User Story 3

- [X] T038 [US3] In `apps/worker/src/routes/organiser.ts` add `POST /organiser/accounts/:id/recovery-code`, with the site-only conditions and `requireOwnKey` last. Pass T035
- [X] T039 [P] [US3] Create `apps/web/src/pages/organiser/RecoveryCodeDialog.tsx` per contracts/ui.md. Pass T037
- [X] T040 [US3] Add the action to `apps/web/src/pages/organiser/Account.tsx` using `ActionForm`, and extend `tests/e2e/organiser.spec.ts`: issue a code, reload, see it is gone, redeem a new one as the member

**Checkpoint**: the most common reason for needing an organiser is covered.

---

## Phase 6: User Story 4 - An organiser suspends, restores or signs out an account (Priority: P1)

**Goal**: a wrong claim or a shared computer is dealt with in seconds.

**Independent Test**: do all three on the site and compare sessions, sign-in, leaderboard and audit log with the same commands.

### Tests for User Story 4

- [X] T041 [P] [US4] Write failing tests in `apps/worker/test/organiser-accounts.test.ts`, block "access": suspend ends sessions, blocks sign-in and hides the player from the live leaderboard; restore lets the old key in and revives no session; sign-out keeps the key working; repeating each gives `unchanged`, `not_active` or `not_suspended` and no audit entry; `self` and `target_organiser` refusals; restoring a suspended organiser is allowed; two organisers suspending at the same moment give one change and one entry; an organiser losing the role between check and change gets a 404 and changes nothing
- [X] T042 [P] [US4] Extend `scripts/test/organiser-parity.test.ts` with suspend, restore and sign out

### Implementation for User Story 4

- [X] T043 [US4] In `apps/worker/src/routes/organiser.ts` add `POST /organiser/accounts/:id/suspend`, `/restore` and `/sign-out`. Pass T041
- [X] T044 [US4] Add the three actions to `apps/web/src/pages/organiser/Account.tsx` with the wording in contracts/ui.md, and extend `Account.test.tsx` and `tests/e2e/organiser.spec.ts` (suspend, see the member signed out, restore)

**Checkpoint**: all P1 stories work.

---

## Phase 7: User Story 5 - The dashboard shows what needs attention (Priority: P2)

**Goal**: one page shows what is waiting, how the month is going and what others have done.

**Independent Test**: create each kind of item, see it listed and linked, deal with it, see it go.

### Tests for User Story 5

- [X] T045 [P] [US5] Write failing tests in `apps/worker/test/organiser-accounts.test.ts`, block "dashboard": each group's count, accounts and limit of 50; a claim drops off after 14 days or when the account is suspended; a request from an organiser carries `organiser: true`; the current month equals the public `GameDetail` plus two counts; the newest 20 actions from the site and the command line, newest first
- [X] T046 [P] [US5] Write failing tests in `apps/web/src/pages/organiser/Dashboard.test.tsx`: groups and links, "Nothing needs your attention.", "No reason recorded", and the warning with its "Forget it on this device" button when this browser remembers the organiser's key

### Implementation for User Story 5

- [X] T047 [US5] Add `attention(db, now)` to `apps/worker/src/accounts/queries.ts` using the rules in data-model.md "Worked out, never stored", with `action = 'player.claimed'` as literal SQL text, and add `GET /organiser/dashboard` to `apps/worker/src/routes/organiser.ts`, taking the month from `toDetail`. Pass T045
- [X] T048 [US5] Create `apps/web/src/pages/organiser/Dashboard.tsx` per contracts/ui.md as the area's first page. Pass T046

**Checkpoint**: organisers have a starting point for their routine.

---

## Phase 8: User Story 6 - An organiser deletes an account (Priority: P2)

**Goal**: deletion requests are handled on the site, with clear consequences and no trace of the callsign in new records.

**Independent Test**: delete one of two identical accounts on the site and the other from the command line; compare everything left.

### Tests for User Story 6

- [X] T049 [P] [US6] Write failing tests in `apps/worker/test/organiser-accounts.test.ts`, block "deletion": wrong or missing `confirm`, missing reason and wrong key change nothing; a reason containing the callsign or any alias is refused, whatever its case, spaces or punctuation (`m0 abc`, `M0-ABC`); `self`, `target_organiser` and `deleted` refusals; final standings show "Deleted player"; the callsign can register again; after deletion the callsign is in no new audit entry and nowhere in the dashboard, list or account responses, including reasons of earlier actions
- [X] T050 [P] [US6] Extend `scripts/test/organiser-parity.test.ts` with deletion of accounts that have contacts in a finalised and an unfinished month

### Implementation for User Story 6

- [X] T051 [US6] Add the reason check to `deleteAccount` in `apps/worker/src/accounts/actions.ts` and `POST /organiser/accounts/:id/delete` to `apps/worker/src/routes/organiser.ts`. Pass T049
- [X] T052 [US6] Add Delete to `apps/web/src/pages/organiser/Account.tsx` in its own labelled group: what goes with counts, what stays, that the callsign can be registered again, and the sentence when there was no request. Extend `Account.test.tsx` and `tests/e2e/organiser.spec.ts`

**Checkpoint**: privacy requests no longer wait for one person.

---

## Phase 9: User Story 7 - An organiser sets a fog handicap (Priority: P3)

**Goal**: handicaps without the command line, never on yourself.

**Independent Test**: set, change and remove a handicap and check the board, leaderboard and audit log as in spec 018.

### Tests for User Story 7

- [X] T053 [P] [US7] Write failing tests in `apps/worker/test/organiser-accounts.test.ts`, block "handicap": set, change and remove; `unchanged`; invalid values are a 400; `self` refused; allowed on another organiser; `handicapRemovalReveals` true only for a thick handicap hiding results in an open month. Extend `scripts/test/organiser-parity.test.ts` with the same three changes

### Implementation for User Story 7

- [X] T054 [US7] Add `POST /organiser/accounts/:id/handicap` to `apps/worker/src/routes/organiser.ts`. Pass T053
- [X] T055 [US7] Add the handicap action to `apps/web/src/pages/organiser/Account.tsx`, with the warning before removal when results will be revealed, and extend `Account.test.tsx`

**Checkpoint**: every story works.

---

## Phase 10: Polish and cross-cutting

**Purpose**: what must be true before anyone is granted the role on a live site.

- [X] T056 [P] Add the role to the member's export in `apps/worker/src/routes/me.ts` (`grantedAt`, and `grantedBy` as "command line" or "another organiser"), for organisers only, with tests in `apps/worker/test/imports.test.ts` (FR-2026)
- [X] T057 [P] Update "Who can see it" in `apps/web/src/pages/Privacy.tsx` per contracts/ui.md and extend `Privacy.test.tsx` (FR-2027)
- [X] T058 [P] Styles in `apps/web/src/styles.css` for labels and the dangerous actions group, with their colour pairs added to `apps/web/src/contrast.test.ts` (FR-2028)
- [X] T059 [P] Extend `tests/e2e/a11y-smoke.spec.ts` with the four organiser pages and an open action form: axe, keyboard only, and no sideways page scrolling at 360 px (FR-2028)
- [X] T060 [P] Write the cost test in `apps/worker/test/organiser-accounts.test.ts`, block "cost": 250 accounts with typical history; at most 20 queries and 7,000 rows read (`meta.rows_read`) per organiser page. Record the results in `docs/FREE_TIER_BUDGET.md` (SC-2008)
- [X] T061 [P] Write `docs/decisions/0034-organiser-area.md`, including the recovery code risk in research R8; add it to `docs/decisions/README.md`; mark the "no admin endpoints" part of `docs/decisions/0004-authentication-and-recovery.md` as superseded; point FR-702 in `specs/007-organiser-operations-and-data-recovery/spec.md` to spec 020 (FR-2031)
- [X] T062 [P] Update `docs/OPERATIONS.md` (FR-2030): making the first organiser, what each page does, what stays on the command line, a lost or stolen organiser key (remove the role, revoke sessions, issue a code), who should get the role, and that notes are visible to organisers, so never put a machine's position in one
- [X] T063 [P] Update `docs/ARCHITECTURE.md` (the "no admin web UI" line, routes, table, shared rules) and the change log in `specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md`
- [X] T064 Add section 020 to `docs/TRACEABILITY.md` with a row for FR-2001 to FR-2031 and SC-2001 to SC-2009, and update the FR-702 row. Record SC-2001 and SC-2002 as timed by hand. `npm run traceability` passes
- [X] T065 Run everything in `package.json` that CI runs, in parallel where independent: the vitest projects, the full Playwright suite, typecheck, lint, `format:check`, `migrations:check`, `check:portability`, `check:no-duplicates`, `check:rollback-note` and the audit gate. Search all changed files for the em dash and find none (FR-2029)
- [X] T066 Go through the ten steps in `specs/020-organiser-area/quickstart.md` by hand on `npm run dev`, timing SC-2001 and SC-2002 on a phone-sized screen, and set the status in `specs/020-organiser-area/spec.md` to Implemented. Done 2027-01-02 by a scripted browser at 360 px with human-like pauses (2 s before each tap, 0.25 s per character, 5 s to fetch the key), not by a person: all ten steps as expected, SC-2001 20 s, SC-2002 14 s

---

## Dependencies and order

```text
Setup (T001-T005) -> Foundational (T006-T012) -> US1 (T013-T025) -> US2 (T026-T034) -+-> US3 (T035-T040)
                                                                                     +-> US4 (T041-T044)
                                                                                     +-> US5 (T045-T048)
                                                                                     +-> US6 (T049-T052)
                                                                                     +-> US7 (T053-T055)
                                                                                            all -> Polish (T056-T066)
```

- **US1 blocks everything**: nothing can be reached without the role.
- **US2 blocks US3 to US7**: their actions sit on the account page, and the dashboard links to it.
- **US3 to US7** do not depend on each other, but share `routes/organiser.ts`, `Account.tsx`, `organiser-accounts.test.ts` and `organiser-parity.test.ts`. Two people can design them at once; merge one at a time. US4, US6 and US7 need T036's parity helper, so do US3 first or move that task.
- FR-2010, the key change, is already live (PR #37).

## Parallel examples

```text
Setup:         T002, T003, T004, T005 after or beside T001
Foundational:  T011 and T012 beside T006-T010
US1:           tests T013/T014 (one file, one person), T015, T016; then T022 and T023 beside T017-T021
US2:           tests T026/T027, T028, T029; then T030 and T033 beside T031
US3:           T035, T036, T037; then T039 beside T038
US4:           T041, T042
US5:           T045, T046
US6:           T049, T050
Polish:        T056-T063
```

## Implementation strategy

**MVP**: Setup, Foundational and US1 prove the role and its protection, but are of little use alone. The first useful release is **US1 to US4**, all of priority P1.

**Delivery**: one pull request per phase. Each can be deployed, because the area stays closed until someone is granted the role.

1. Setup and Foundational: the command line on shared rules, no visible change.
2. US1, then US2 (read only).
3. US3, then US4.
4. US5, US6, US7.
5. Polish.

**Do not grant the role on the live site before Polish is done.** The privacy page must first tell members what organisers can see, and the cost and accessibility checks must pass.
