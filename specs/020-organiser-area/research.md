# Research: Organiser area (stage 1)

Checked against the code on `main` at e8974a5, radio-kit v0.10.0 and Worked All's `apps/worker/src/organisers/`. "Site" is the organiser area, "CLI" is `npm run admin`.

## R1. Where the role lives

**Decision**: a new table, `organisers (player_id primary key, granted_at, granted_by)`. `granted_by` uses the audit actor form (R4). A player is an organiser when they have a row **and** `players.status = 'active'`.

**Rationale**: suspension takes the role out of force without deleting it, as FR-2004 and the "suspended organiser" edge case need. A separate table stays empty on a club that does not use the feature (FR-2001).

**Alternatives**: a column on `players` (every query that selects `*` from players would then carry the role, a leak waiting to happen); a list in `settings` (no foreign key, no safe concurrent change).

## R2. One set of rules for the site and the CLI

**Decision**: move the account rules out of `scripts/admin.ts` into `apps/worker/src/accounts/actions.ts`. Each function takes a `D1Database`, the target's id, the actor, the reason and the time, and returns a typed outcome: changed, unchanged or refused with a code. The CLI keeps its messages, confirmations, exit codes and JSON output, and calls the same functions. `scripts/lib/d1.ts` gains a method that hands out its binding.

**Rationale**: FR-2015 asks for one shared set of rules. `admin.ts` already imports from the Worker (`auth/crypto.js`), and its D1 wrapper already holds a real `D1Database`, locally and remotely, so no second database layer is needed. The CLI's existing tests stay as the proof that its behaviour did not change.

**Alternatives**: a copy in the Worker checked by tests (two places to change); a shared package of SQL text (neither side needs the indirection).

**Kept differences**: the CLI's `sessions revoke` writes an audit entry even when nothing was signed in; the site says so and records nothing (User Story 4, scenario 4). The CLI may act on organisers and on anyone's own account.

## R3. All or nothing, with the check inside the transaction

**Decision**: every change is one D1 batch whose **first** statement is its audit entry, with the precondition built in:

```sql
INSERT INTO audit_log (at, actor, action, subject, details_json)
VALUES (?1, ?2, (SELECT ?3 WHERE <precondition>), ?4, ?5)
```

If the precondition is false, `action` is NULL, the NOT NULL constraint fails and the whole batch rolls back. The caller recognises `audit_log.action` in the error, reads the account again and returns the right refusal. On the site the precondition always includes "the actor is still an active organiser".

**Rationale**: gives exactly one audit entry per change (FR-2024), all or nothing (FR-2016), and no gap between check and change. `claim.ts` already relies on the same constraint behaviour. Checked in SQLite: a false precondition left the other table untouched.

**Alternatives**: `WHERE` guards on each statement (a refused change is silent, and the audit entry can be written without it); checking first and changing afterwards (a race).

**The last organiser** (FR-2003, SC-2007): on the site the actor is an active organiser when the batch runs, so removing someone else always leaves one. Only giving up your own role can empty the list; its precondition is that another active organiser exists. D1 runs batches one after another, so if two organisers remove each other, the second batch finds its actor is no longer an organiser and rolls back.

## R4. Naming the actor without keeping callsigns

**Decision**: the site writes actor `organiser:<player id>`; the CLI keeps `organiser`. The reader turns the id into the current callsign, or "Deleted player".

**Rationale**: an organiser can later be deleted, and a callsign stored as the actor would stay in the log. The same form is already used for `player:<id>`.

## R5. Showing organiser actions safely

The audit log holds more than the site may show: `details_json` has fleet commitments, rule changes, file names and lists of callsigns, and older entries keep the callsign of an account that has since been deleted (known, and stated on the privacy page).

**Decision**: one reader, `accounts/history.ts`, builds each line from an allowlist:

- time, actor (R4), action as plain words, and the reason (`details.note`);
- for account actions, the account found through `details.playerId`, or through the subject for entries without one, and then only if that account already existed when the entry was written (a freed callsign may have a new owner);
- for game actions, the month;
- nothing else from `details_json`. An unknown action is shown as "Other change" with no details.

When the account has been deleted, the line says "Deleted player" and **leaves out the reason** of every entry except the deletion itself, because an older reason may contain the callsign (FR-2017, User Story 6, scenario 4).

**Free text**: a CLI `--note` was written for a private log and would now be readable by organisers, who also play. The operations guide and the CLI help will say so (never put a machine's position in a note).

**Deletion reasons** are refused if they contain the account's callsign or any of its aliases, compared without case, spaces or punctuation.

## R6. Answering like an unknown address

**Decision**: `requireOrganiser` runs before anything else in every organiser handler and throws the router's own `NOT_FOUND` ("No such API endpoint"). Three details matter:

1. It uses `auth.getPrincipal`, not `requireSession`: the latter answers 401 and clears the cookie, which an unknown address does not do.
2. It runs **before** the same-origin check, body parsing and rate limits, each of which answers differently from 404.
3. The router answers `405 METHOD_NOT_ALLOWED` for a known path with the wrong method, which would reveal the path. War Machines' `Router` subclass overrides `match` and turns that into `NOT_FOUND` for `/organiser` and everything below it, for everyone.

**Consequence**: an organiser whose session has expired also gets 404. The organiser pages therefore re-read `/auth/me` on a 404 and, if signed out, show the normal sign-in prompt.

The web bundle contains the organiser pages' code, as the project is open source. What must not leak is whether this club has organisers or who they are.

## R7. Re-entering the key

**Decision**: extract the check in `auth/rotate.ts` (live since PR #37) into `auth/current-key.ts` and use it for both. For organiser actions it counts as sign-in does: one attempt per client (30 in 15 minutes) before the check, given back if right, and one failure per callsign (10 in 15 minutes) if wrong. It runs last, after every other check, so a mistyped form costs no attempt.

**The remembered key**: FR-2007 forbids filling it in, but it also sits in the browser's storage, where someone at an open browser could read it. The organiser dashboard therefore shows a warning with a "Forget it on this device" button when this browser remembers the organiser's key.

**FR-2010** is done and merged (PR #37): a session alone can no longer change the key.

## R8. Hidden information

**Decision**: organiser handlers never read `machines`, `fleet_seed`, `shots_json` or contacts. The current month comes from `toDetail` (the public view), plus two counts. Results are read only with `games.finalised_at IS NOT NULL`. A test requests every organiser address in normal, fog, thick-fog, hidden-fleet, team and shared-hit months with handicapped players, and compares the responses for two different fleets byte by byte (the method of spec 018, R10).

**A risk that cannot be designed away**: an organiser can issue a recovery code for another player and redeem it themselves. They would then see that player's board, and every player in a month faces the same fleet. The CLI has the same power today. What limits it: it needs the organiser's own key, it is audited and shown to all organisers, it signs the member out and stops their key, so the member notices, and it does not work on other organisers. The ADR must record it, and the operations guide must say that the role is only for trusted people.

## R9. Cost

Budget: 1% of the free daily allowance is 50,000 D1 rows read (SC-2008).

**Contact counts in the list**: counting stored contacts for a page of 25 members could read 60,000 rows at the limits (2,400 contacts each over 24 months). **Decision**: the list sums `game_results.eligible_qsos`, one row per member and month. It can differ from the CLI's count where contacts arrived too late to count or have passed retention, so the column is called "Contacts counted". The account page counts the stored contacts of its one member exactly.

**Audit queries**: every upload writes an audit entry, so a club of 250 can hold over 100,000. **Decision**: three partial indexes, so these reads touch only organiser actions and claims, and an upload's entry costs no extra write:

| Index | Serves |
|---|---|
| `(at) WHERE substr(actor, 1, 9) = 'organiser'` | newest 20 actions |
| `(subject, at) WHERE substr(actor, 1, 9) = 'organiser'` | one account's history |
| `(at) WHERE action = 'player.claimed'` | claims in the last 14 days |

SQLite uses a partial index only when the query repeats its condition as literal text. Checked with `EXPLAIN QUERY PLAN`: all three are used.

**Estimates** for 250 members, to be confirmed by a test that reads D1's `rows_read`: list page up to 3,000 rows, dashboard up to 2,000, account page up to 6,500. Ten of each in a day would be about 115,000 at the worst case and well under 50,000 for typical accounts.

**Deletion** is the exception: removing a member with thousands of contacts writes several rows for each one and can use more than 1% of the 100,000 daily writes. It costs the same from the CLI. SC-2008 is amended to leave it out.

## R10. The role in the web app

**Decision**: `/auth/me` adds `organiser: true` to the principal for organisers only, in the query it already makes. The sign-in, recovery and remembered-key paths use radio-kit's response, which has no such field, so the web app re-reads `/auth/me` after them. This also fixes the fog handicap banner, which today appears only after a reload for the same reason.

Organiser pages are one lazily loaded chunk. For anyone else the addresses show the existing "Square not found" page.

## R11. Other choices

- **Addresses use the account's id**, not its callsign, so callsigns stay out of request logs and visitor statistics, and deleted accounts still have a page.
- **Visitor statistics** (ADR-0030) send page addresses to Cloudflare. Ids are harmless, but searches go in the query string, so the list keeps its search in page state only.
- **Limit on changes**: 60 an hour per organiser (FR-2011).
- **Errors**: one new code, `ORGANISER_REFUSED` (409), with `details.reason` naming the case.
- **No new dependency**, setting, secret or Cloudflare product.
