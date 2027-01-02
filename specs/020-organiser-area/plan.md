# Implementation Plan: Organiser area on the website (stage 1)

**Branch**: `020-organiser-area` | **Date**: 2027-01-02 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/020-organiser-area/spec.md`

## Summary

Named members can hold an organiser role, stored in a new `organisers` table and checked on every request. Organisers get four pages (dashboard, accounts, one account, organisers) and an API under `/organiser` that answers everyone else exactly as an unknown address does.

The account rules move out of `scripts/admin.ts` into one Worker module that both the site and the command line call, so they cannot drift apart. Every change is a single D1 batch whose first statement is its audit entry with the precondition built in: if the account or the organiser's role has changed in the meantime, everything rolls back. Adding an organiser, issuing a recovery code and deleting an account also need the organiser's own access key.

The pages read no fleet data, no contacts and no unfinished results, and a test proves it by comparing responses across two different fleets.

## Technical Context

**Language/Version**: TypeScript 5.9 (`strict`), ES2022

**Primary Dependencies**: React 19 and Vite 8 (web); Cloudflare Workers with D1; `@sdarc/radio-kit` v0.10.0, unchanged; workspace packages. No new dependency

**Storage**: D1 migration `0008_organisers.sql`: one table and three partial indexes on `audit_log` ([data-model.md](data-model.md))

**Testing**: Vitest projects (`shared`, `web`, `worker`, `scripts`); Playwright with `@axe-core/playwright`

**Target Platform**: Cloudflare Workers Free plan; latest two versions of Chrome, Edge, Firefox and Safari, desktop and mobile

**Project Type**: Web application and command line in the existing monorepo

**Performance Goals**: every organiser page within 2 seconds for 250 accounts; at most 20 D1 queries and 7,000 rows read per request; no extra query for anyone else

**Constraints**: 10 ms CPU and 50 D1 queries per request; under 1% of daily allowances in normal use, deletions excepted (research R9); responses for non-organisers unchanged; 360 px width; WCAG 2.2 AA; normal dashes only

**Scale/Scope**: 1 to 10 organisers, 250 accounts; 12 API routes, 4 pages, 3 commands, 1 table, 1 ADR

No open questions remain; decisions are in [research.md](research.md).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| # | Principle | How this plan complies | Status |
|---|---|---|---|
| I | Free-Tier First | Same Worker and D1. Queries bounded and indexed; costs measured by a test. Rebuilds and finalising stay on the command line | PASS |
| II | Portable, Club-Owned | The role is data, granted per installation. Nothing club-specific in source. No organiser, no change | PASS |
| III | Server-Authoritative | No route changes a contact or a result directly. Suspension and deletion have today's effects | PASS |
| IV | Immutable Completed Games | Final standings are kept on deletion, as today. No game or rule can be changed from the site | PASS |
| V | Hidden Information | No organiser handler reads fleet, seed, shots or contacts; only finalised results. Leak test across month types and two fleets. Remaining risk of misusing recovery codes recorded (research R8) | PASS |
| VI | Security and Privacy | Role re-read per request; origin check, limits and bounded input on every change; own key for the three weightiest; codes shown once and stored as verifiers; recovery stays organiser-approved. Only the role is newly stored | PASS |
| VII | Test-First, Verified | Access, leak, parity and concurrency tests are written before the code they check | PASS |
| VIII | Accessible, Responsive | Existing components, text labels, focus handling, axe checks on all four pages | PASS |
| - | Engineering constraints | Numbered migration with rollback note; typed contracts and one new stable error code; ADR-0034 supersedes part of ADR-0004 | PASS |

No violations, so Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/020-organiser-area/
├── plan.md              # This file
├── research.md          # Decisions R1 to R11
├── data-model.md        # Table, rules per action, types
├── quickstart.md        # How to check it
├── contracts/
│   ├── api.md           # /organiser routes
│   ├── admin-cli.md     # organiser commands
│   └── ui.md            # Pages and wording
├── checklists/
│   └── requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
migrations/0008_organisers.sql            # new
packages/shared/src/
├── api.ts                                # organiser types; Principal.organiser
└── errors.ts                             # ORGANISER_REFUSED
apps/worker/src/
├── accounts/
│   ├── actions.ts                        # new: the shared rules (site and command line)
│   ├── organisers.ts                     # new: role check, list, grant, remove
│   ├── queries.ts                        # new: list, account, attention
│   └── history.ts                        # new: safe view of the audit log
├── auth/current-key.ts                   # new: extracted from rotate.ts
├── auth/rotate.ts                        # uses it
├── auth/guards.ts                        # LIMITS.organiserChange
├── http/router.ts                        # 405 becomes 404 under /organiser
├── routes/organiser.ts                   # new: guard and routes
├── routes/auth.ts                        # /auth/me adds organiser
├── routes/me.ts                          # export adds the role
└── index.ts                              # registers the routes
apps/worker/test/
├── organiser-access.test.ts              # new: SC-2005, SC-2006, SC-2007
├── organiser-accounts.test.ts            # new: actions, history, cost
└── organiser-leak.test.ts                # new: SC-2004
scripts/
├── admin.ts                              # organiser commands; account commands call accounts/actions.ts
├── backup.ts                             # counts organisers
├── lib/d1.ts                             # hands out its binding
└── test/organiser-parity.test.ts         # new: SC-2003
apps/web/src/
├── App.tsx                               # lazy routes, menu link
├── lib/app-state.tsx                     # re-reads /auth/me after sign-in
├── pages/Auth.tsx                        # uses that
├── pages/Privacy.tsx                     # what organisers see
├── pages/organiser/                      # new: Dashboard, Accounts, Account, Organisers,
│                                         #      ActionForm, RecoveryCodeDialog and tests
└── styles.css                            # badges and action groups
tests/e2e/organiser.spec.ts               # new; a11y-smoke.spec.ts extended
docs/
├── decisions/0034-organiser-area.md      # new; 0004 marked superseded in part
├── ARCHITECTURE.md  OPERATIONS.md  FREE_TIER_BUDGET.md  TRACEABILITY.md
specs/007-.../spec.md                     # FR-702 points to this spec
specs/006-.../contracts/api-v1.md         # change log
```

**Structure Decision**: keep the monorepo layout. The rules live in the Worker under `accounts/`, without HTTP concerns, because the command line already imports from there. `routes/organiser.ts` holds only the guard, input checks and responses.

## Delivery order

Steps 1 to 3 change nothing visible. The area opens only when someone is granted the role, so each step can be merged and deployed on its own.

1. **Shared rules**: move suspend, restore, sign out, handicap, recovery and delete into `accounts/actions.ts`; the command line calls them. Existing CLI tests pass unchanged. Extract the key check.
2. **Role and guard** (Story 1): migration, `organiser` commands, `/auth/me`, the 404 behaviour and access sweep, organisers page and menu link.
3. **Finding accounts** (Story 2): list, account page and history, with the leak test.
4. **Acting on accounts** (Stories 3 and 4): recovery code, suspend, restore, sign out; parity and concurrency tests.
5. **Dashboard** (Story 5).
6. **Deletion and handicaps** (Stories 6 and 7).
7. **Finish**: privacy page, export, backup count, ADR-0034, guides, traceability, cost measurements, accessibility.

Grant the role on the live site only after step 7, when the privacy page tells members what organisers can see.

## Complexity Tracking

None.
