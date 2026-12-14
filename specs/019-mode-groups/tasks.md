---

description: "Task list for 019 mode groups"
---

# Tasks: Mode groups

**Input**: Design documents from `/specs/019-mode-groups/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/admin-cli.md](contracts/admin-cli.md), [contracts/api-changes.md](contracts/api-changes.md), [contracts/ui-wording.md](contracts/ui-wording.md), [quickstart.md](quickstart.md)

**Tests**: Included. Constitution VII requires test-first work and verified acceptance. Within each story, write the tests first and see them fail.

**Organization**: Tasks are grouped by user story so each story can be built, tested and shipped on its own. US1 to US4 are as in spec.md: US1 a phone month counts every phone contact, US2 groups combine with named modes, US3 everyone can read which modes count, US4 organisers choose and change groups.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: The user story the task belongs to

## Path conventions

Monorepo: `packages/shared/src`, `packages/shared/test`, `packages/game-engine/src`, `packages/game-engine/test`, `apps/worker/src`, `apps/worker/test`, `apps/web/src`, `scripts/`, `scripts/test/`, `tests/e2e/`, `docs/`.

## Rules that apply to every task

- No em dashes in any user-facing text, docs, comments or commit messages; use "-" or rewrite.
- Never change how a contact is checked: `isModeAllowed(rules, mode)` on `rules.modes` stays the only check, in `packages/game-engine/src/scoring.ts`, `apps/worker/src/routes/imports.ts`, `apps/web/src/features/upload/importer.ts`, `apps/web/src/lib/live-spots.ts` and `scripts/admin.ts` (`game load`, `set-modes` deletion). Groups reach those checks only as an expanded `modes` list (research R1).
- A month with no `modeChoice` must read and behave exactly as today (FR-1904, SC-1903). Every new wording branch is guarded by `rules.modeChoice !== undefined`.
- Only `expandModeChoice` calls `modeGroupMembers`. Nothing that reads a stored month (scoring, rebuild, replay, verify, wording) may call the kit's grouping (FR-1905).
- Group tokens are lower case `phone` and `digital`; named modes are upper case. `cw` typed by an organiser is the mode `CW`, never a token (research R3).
- Run vitest from PowerShell (or a shell that reports the drive as `L:`): from Git Bash the lowercase `l:` path loads vitest twice and every file fails.

---

## Phase 1: Setup (shared infrastructure)

**Purpose**: The kit release that lists each group's members.

- [X] T001 Pin radio-kit v0.10.0 in `package.json` (`"@sdarc/radio-kit": "github:m1dst/radio-kit#v0.10.0"`) with `npm install --allow-git=all "@sdarc/radio-kit@github:m1dst/radio-kit#v0.10.0"` (npm 12 refuses the git install under `.npmrc` `allow-git=root`; leave `.npmrc` unchanged). Check that only the kit changed in `package-lock.json`, then run `npm run check:kit-pin -- --strict` and `npm run check:no-duplicates`. `modeGroupMembers` and `ListedModeGroup` are then exported through `@war-machines/shared` (it re-exports `@sdarc/radio-kit/ham`)

**Checkpoint**: `npm test`, `npm run typecheck` and `npm run lint` pass; nothing behaves differently yet.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: The rules can hold a group choice, expand it, and validate it. Every story needs this.

- [X] T002 [P] In `packages/shared/src/api.ts` add to `GameRules`, after `modes`: `modeChoice?: string[]` with the comment "What the organiser chose when the month counts a mode group (spec 019): the group tokens `phone` and `digital` and named modes. For wording only: whether a contact counts is decided by `modes`, which holds the groups' members as they were when the rules were written. Absent: no group." Update the `modes` comment to say that with groups it holds the expanded list. In `RulesChange` add to the `from`/`to` comment: "For modes, the organiser's choice, which may contain `phone` and `digital` (spec 019)." Check that `PublicGameRules` carries `modeChoice` (it is built from `GameRules`; add it to any explicit pick list). Run `npm run typecheck`
- [X] T003 [P] Write failing tests in `packages/shared/test/mode-groups.test.ts` for `expandModeChoice` per data-model.md: `["phone", "FT8"]` gives `modeChoice ["phone", "FT8"]` and `modes` = `modeGroupMembers('phone')` plus `FT8`, sorted, without repeats; `["digital", "FT8"]` gives `modeChoice ["digital"]` (FT8 is covered and dropped) and `modes` = the digital members; `["FT8", "phone"]` gives the same `modes` as `["phone", "FT8"]` and `modeChoice` in the given order `["FT8", "phone"]`; `["phone", "digital", "CW"]` keeps all three; a list with no group token (`["FT8", "FT4"]`) gives `{ modes: ["FT8", "FT4"] }` in the given order and no `modeChoice`, exactly as today; the result's `modes` never contains `SSTV`, `ATV` or `FAX`
- [X] T004 [P] Write failing tests in `packages/shared/test/mode-groups.test.ts` for `parseModeChoice` per contracts/admin-cli.md: `all` (any case, trimmed) gives `'all'`; `phone`, `Phone`, `PHONE` give the token `phone`; `digital` likewise; `cw` and `CW` give the mode `CW`; other entries are upper-cased and trimmed; repeats removed keeping the first; empty entries ignored. Refusals throw `ModeChoiceError` with the contract's message text: `all,phone` ("\"all\" cannot be combined with groups or modes; use \"all\" on its own."), `other` ("Unknown group \"other\"; the groups are phone and digital (CW is a mode). Name other modes one by one, e.g. SSTV."), `picture` and `Picture` (the same message naming `picture`), an empty list, and a malformed mode (`F T8`). `SSTV` and `PICTURES` are accepted as named modes (only `other` and `picture` are reserved)
- [X] T005 Create `packages/shared/src/mode-groups.ts` and export it from `packages/shared/src/index.ts`: `export const MODE_GROUP_TOKENS = ['phone', 'digital'] as const`, `export type ModeGroupToken`, `export class ModeChoiceError extends Error`, `parseModeChoice(input: string): 'all' | string[]` and `expandModeChoice(choice: readonly string[]): { modes: string[]; modeChoice?: string[] }` as specified in data-model.md "Mode group" and research R4 (drop named modes covered by a chosen group, expand with `modeGroupMembers`, sort `modes`; with no token, return the named list unchanged and no `modeChoice`). Pass T003 and T004
- [X] T006 [P] Write failing tests in `packages/game-engine/test/defaults.test.ts` (block "modeChoice") for `validateRules` per data-model.md "Validation": a `modes` list of 200 entries is valid and 201 is refused; every existing fixture and default rules object still validates; `modeChoice` is refused with `modes: 'all'` or `modes` absent; with 0 or more than 32 entries; with repeats; with no group token (`["FT8"]`); with an invalid entry (`"Phone"`, `"other"`, `"ft8"`); with a named entry not in `modes`. `{ modeChoice: ["phone", "FT8"], modes: <expanded> }` is valid. Members are not checked against the kit: a `modes` list that is not today's expansion is still valid
- [X] T007 In `packages/game-engine/src/rules.ts` `validateRules`: raise the `modes` cap from 30 to 200 ("modes must be \"all\" or a list of 1 to 200 modes"), and add the `modeChoice` checks of T006, with messages naming the rule (for example "modeChoice needs a list of modes", "modeChoice must name the group phone or digital", "modeChoice names FT8, which is not in modes"). In `packages/game-engine/src/version.ts` set `RULES_VERSION = '1.7.0'` and update any test that pins the version string. Pass T006
- [X] T008 Run `npm test` and confirm no existing engine, Worker, scripts or web test changed result (SC-1903); fix only tests that assert the rules version string

**Checkpoint**: group choices can be parsed, expanded and validated; nothing uses them yet.

---

## Phase 3: User Story 1 - A phone month counts every phone contact (Priority: P1) 🎯 MVP

**Goal**: A month created with the Phone group counts SSB, AM, FM and digital voice contacts, in the preview and on the server alike.

**Independent Test**: Prepare a month with `--modes phone`, upload a log with SSB, `SSB/USB`, LSB, AM, FM, `DIGITALVOICE/DMR`, CW, FT8, `MFSK/FT4`, SSTV and `FOO`, and check that preview and server count exactly the voice contacts (spec US1).

### Tests for User Story 1

- [X] T009 [P] [US1] Write a failing agreement test in `apps/worker/test/imports.test.ts`, block "mode groups": seed `game.defaultRules` (as `api.test.ts:52` does) with `modeChoice: ["phone"]` and its expanded `modes`; create the month; for every name in `modeGroupMembers('phone')`, `modeGroupMembers('digital')`, `CW`, `SSTV`, `ATV`, `FAX` and `FOO`, upload one contact (MODE, or `MFSK` with SUBMODE for FT4 and JS8, `DIGITALVOICE` with SUBMODE for DMR) and assert that the server stores it exactly when the browser's rule (`isModeAllowed(rules, normalizeMode(mode, submode))`, the same call the importer makes) says it counts, and that the others come back as `MODE_NOT_ALLOWED`. Repeat with `["digital"]` (SC-1902)
- [X] T010 [P] [US1] Write a failing test in `apps/worker/test/lifecycle.test.ts`: when the Worker creates a month from a template with `modeChoice: ["phone"]` and a deliberately stale `modes` (`["SSB"]`), the created month's `rules.modes` is today's `expandModeChoice(["phone"]).modes` and its `modeChoice` is `["phone"]` (research R6); a template without `modeChoice` creates exactly the rules it did before
- [X] T011 [P] [US1] Write a failing test in `packages/game-engine/test/scoring.test.ts`, block "mode groups": score the same contacts under `expandModeChoice(["phone"])` and under a hand-written `modes` list equal to it, and assert identical results; then replay a month whose stored `modes` came from an older expansion (a list missing `FM`) and assert that FM contacts do not count, proving results follow the snapshot, not the installed kit (SC-1904)
- [X] T012 [P] [US1] Write failing tests in `scripts/test/integration.test.ts`: `game prepare <ID> --modes phone` stores `modeChoice ["phone"]` and the expanded `modes`; its printed line reads "phone"; `game load` with a mixed file counts the same contacts as T009; `game verify <ID>` on that month then reports a match (US1-4) (*changed during implementation*: the `game load` mixed-file case was not written; `game verify` on the grouped month covers the same agreement)

### Implementation for User Story 1

- [X] T013 [US1] In `apps/worker/src/services/games.ts` `buildGameCreation`: when `rulesTemplate.modeChoice` is present, set `modes` and `modeChoice` from `expandModeChoice(rulesTemplate.modeChoice)` instead of copying `rulesTemplate.modes`; otherwise keep `modes: rulesTemplate.modes ?? 'all'` exactly. Pass T010 (*changed during implementation*: templates are re-expanded only for a new month, not for `game replace`, which keeps the replaced month's saved list)
- [X] T014 [US1] In `scripts/admin.ts`: make `buildGameCreationSql` mirror T013; make `parseModesArg` return `parseModeChoice(input)` mapped to `CliError('INVALID_MODES', e.message, EXIT.USAGE)` on `ModeChoiceError`; where `game prepare` and `game replace` apply `--modes`, set `{ modes: 'all' }` (removing `modeChoice`) for `'all'`, and otherwise spread `expandModeChoice(list)`, deleting any old `modeChoice` when the result has none. Pass T012 (*changed during implementation*: like T013, no re-expansion for a replacement)
- [X] T015 [US1] Confirm T009 and T011 pass with no change to `isModeAllowed`, `scoring.ts`, `imports.ts`, `importer.ts` or `live-spots.ts`. If one fails, fix the expansion, not the check

**Checkpoint**: a phone month counts phone contacts end to end. This is the MVP.

---

## Phase 4: User Story 2 - Groups combine with named modes (Priority: P1)

**Goal**: Groups combine with each other and with named modes; impossible combinations are refused.

**Independent Test**: Set modes to Digital plus a named unrecognised mode, then Phone plus CW, upload the same mixed log, and check that each contact counts under exactly the choices that match it; `all,phone` and `other` are refused (spec US2).

### Tests for User Story 2

- [X] T016 [P] [US2] Add to `apps/worker/test/imports.test.ts`, block "mode groups": a month with `modeChoice ["digital", "FOO"]` counts every digital member and `FOO`, and refuses `SSB`, `CW` and `SSTV`; a month with `["phone", "CW"]` counts voice and CW and refuses `FT8`
- [X] T017 [P] [US2] Add to `scripts/test/integration.test.ts`: `game prepare --modes all,phone` and `--modes other` and `--modes picture` exit 2 with the contract messages and create nothing; `--modes digital,FT8` stores `modeChoice ["digital"]`; `--modes Phone,cw` stores `modeChoice ["phone", "CW"]`

### Implementation for User Story 2

- [X] T018 [US2] Make T016 and T017 pass. Expected to need no code beyond Phase 2 and T014; if a refusal message differs from contracts/admin-cli.md, fix `parseModeChoice` in `packages/shared/src/mode-groups.ts`

**Checkpoint**: every combination in the spec counts the right contacts.

---

## Phase 5: User Story 3 - Everyone can read which modes count (Priority: P1)

**Goal**: Every page that describes a month's modes uses group words, as contracts/ui-wording.md says, and months without groups read exactly as before.

**Independent Test**: For months counting each group, each pair, a group with named modes, a named list and "any mode", check every place in contracts/ui-wording.md "Pages" (spec US3, SC-1906).

### Tests for User Story 3

- [X] T019 [P] [US3] Write failing tests in `packages/shared/test/mode-groups.test.ts` for wording: `describeModes` gives "phone", "digital modes", "phone and FT8", "digital modes and CW", "phone, digital modes and CW"; `modesLabel` gives "Phone only", "Digital modes and CW only", "Phone and FT8 only", "Any mode", "FT8 and FT4 only", and "FT8 only" for a snapshot without `modes`; `groupCoverage('phone')` is "SSB, AM, FM and digital voice (D-STAR, DMR, C4FM, FreeDV, M17)" and `groupCoverage('digital')` is "data modes such as FT8, FT4, JS8, RTTY, PSK31 and Olivia"; `describeModes` for every existing named list is unchanged (compare with the current function's output on the lists used in `packages/shared/test/shared.test.ts`)
- [X] T020 [P] [US3] Write failing tests in `apps/web/src/web.test.tsx`, block "mode groups", one per row of contracts/ui-wording.md "Pages", for a month with `modeChoice ["phone", "FT8"]`: rules panel text and the coverage note; history line "Modes changed from SSB only to phone only" (a `RulesChange` with `from ["SSB"]`, `to ["phone"]`); upload preview "What counts: Phone and FT8 only", and for a log with SSB, FM, FT8, CW and SSTV contacts its "Mode or band not counted" counter is 2 (CW and SSTV) (US1-2); welcome "; only contacts in phone and FT8 count"; help "Only phone and FT8 count this month; other modes don't."; options current "Phone and FT8 only"; plus one test per row that a month with `modes ["FT8", "FT4"]` and no `modeChoice` renders exactly today's text (*changed during implementation*: the welcome and help wording is covered by the shared `describeModes` tests and the e2e check, not by direct page tests; the page code for US3 was written before these tests, so they were not seen to fail first)
- [X] T021 [P] [US3] Write failing tests in `apps/web/src/lib/certificate/layout.test.ts` and in the moments tests (the file that covers `apps/web/src/lib/moments.ts`, `apps/web/src/web.test.tsx` if none): a group month's rules line and battle report option read "Phone and FT8 only"; a named-list month still reads "FT8, FT4 only" as today
- [X] T022 [P] [US3] Write a failing test in `apps/web/src/lib/live-spots.test.ts`, block "mode groups": a filter built from the rules `expandModeChoice(["phone"])` keeps spots in SSB, FM and DMR and drops FT8 and CW spots; with `expandModeChoice(["digital"])` it keeps FT8, FT4, JS8 and RTTY spots and still drops one-way beacon spots (WSPR, FST4W) (FR-1910, US3-6). It must pass with no change to `apps/web/src/lib/live-spots.ts` once T005 exists

### Implementation for User Story 3

- [X] T023 [US3] In `packages/shared/src/qso.ts` make `describeModes` read `rules.modeChoice ?? rules.modes ?? LEGACY_MODES`, writing `phone` as "phone" and `digital` as "digital modes" and joining as today; in `packages/shared/src/mode-groups.ts` add `modesLabel(rules)` ("Any mode", or `describeModes` + " only" with the first letter capitalised) and `groupCoverage(token)` with the exact texts of T019. `describeModes` must accept the `RulesChange` lists too (a list in place of rules). Pass T019
- [X] T024 [US3] In `apps/web/src/components/Rules.tsx`: `modesText` uses `modesLabel`; under it, when `modeChoice` is present, add one line per chosen group, "Phone covers {groupCoverage}." / "Digital covers {groupCoverage}.", then "Modes not in a group count only when named."; the history phrase (around line 162) uses `describeModes` on the change's list so tokens read as words (*changed during implementation*: `modesText` now takes the rules, not the modes list; the notes use a new `rules-note` class; `RulesChangedNotice` decides widened or narrowed from the expanded lists)
- [X] T025 [P] [US3] In `apps/web/src/pages/Welcome.tsx` use "; only contacts in {describeModes} count" only when `rules.modeChoice` is present, keeping today's "; {describeModes} count" otherwise; in `apps/web/src/features/upload/UploadFlow.tsx` and `apps/web/src/pages/Options.tsx` (`current`) use `modesLabel`; check `apps/web/src/pages/Help.tsx` and `apps/web/src/components/Board.tsx` read correctly through `describeModes` with no change
- [X] T026 [P] [US3] In `apps/web/src/lib/certificate/layout.ts` (line 142) and `apps/web/src/lib/moments.ts` (line 503) use `modesLabel(rules)` when `rules.modeChoice` is present, and keep today's `join(', ')` otherwise. Pass T020 and T021

**Checkpoint**: every page reads group months in plain words; other months are unchanged.

---

## Phase 6: User Story 4 - An organiser chooses and changes groups (Priority: P2)

**Goal**: Organisers use groups in the default rules and change a running month to or from groups through the audited path, and are told to ask for uploads again when modes widen.

**Independent Test**: Change a running month between named modes, groups and "any mode" in both directions; check stored contacts, recomputed results, audit entries and the printed lines (spec US4, quickstart steps 4 to 6).

### Tests for User Story 4

- [X] T027 [P] [US4] Write failing tests in `scripts/test/integration.test.ts`, block "set-modes with groups": `SSB` to `phone` keeps SSB contacts, stores the expanded `modes` and `modeChoice ["phone"]`, prints the upload-again line, and writes a `game.set_modes` audit row with `from ["SSB"]`, `to ["phone"]`, `fromModes ["SSB"]` and `toModes` = the expansion; `phone` to `SSB` deletes stored FM, AM and DMR contacts, removes `modeChoice`, does not print the upload-again line, and writes `from ["phone"]`, `to ["SSB"]` with `fromModes`/`toModes`; `FT8` to `FT4` writes exactly today's audit row (no `fromModes`/`toModes`); setting the same choice again says "nothing changed"; a finalised month is refused as today
- [X] T028 [P] [US4] Write failing tests in `scripts/test/integration.test.ts`: `settings set game.defaultRules` with `{"modeChoice": ["phone", "FT8"], ...}` stores the expanded `modes` (replacing any given), and with `"modeChoice": ["other"]` is refused with the contract message
- [X] T029 [P] [US4] Write a failing test in `apps/worker/test/api.test.ts`: a game whose audit log has a modes change with group tokens returns `rulesChanges` with `from`/`to` as recorded (tokens included), and the public rules carry `modeChoice` (contracts/api-changes.md) (*changed during implementation*: the test lives in `apps/worker/test/logo.test.ts`, beside the other `rulesChanges` tests)

### Implementation for User Story 4

- [X] T030 [US4] In `scripts/admin.ts` `amendCountingRules`: for a modes patch, build `next` from `expandModeChoice` (or `'all'`), deleting `modeChoice` when the result has none; use `next.modes` (not the patch) in the `dropped` count and the `DELETE ... json_each` statement; write the audit `from`/`to` as the choice (`rules.modeChoice ?? rules.modes ?? null`, and the new equivalent) and add `fromModes`/`toModes` only when either side has `modeChoice`; print the upload-again line whenever `next.modes` contains a mode the old `modes` did not (`'all'` counts as every mode; absent counts as FT8), replacing the current condition. Pass T027
- [X] T031 [US4] In `scripts/admin.ts` `case 'game.defaultRules'` (around line 491): when the JSON has `modeChoice`, replace `modes`/`modeChoice` with `expandModeChoice(modeChoice)` before `validateRules`, mapping `ModeChoiceError` to the usage error. Pass T028
- [X] T032 [US4] Check the Worker route that builds `rulesChanges` from `game.set_modes` audit rows passes `from`/`to` through unchanged and ignores `fromModes`/`toModes`; adjust only if T029 fails (*changed during implementation*: `fromModes`/`toModes` are now passed through to the API, so the rules notice can compare the expanded lists (contracts/api-changes.md))

**Checkpoint**: organisers can run groups through every admin path, with audit and the right prompts.

---

## Phase 7: Polish & cross-cutting concerns

**Purpose**: Explanations, documentation and the final checks (FR-1911 to FR-1913).

- [X] T033 [P] In `apps/web/src/pages/Options.tsx`: replace the "Modes that count" `choices` text with the one in contracts/ui-wording.md "Options page"; add the combinations listed there (locator rule, bands, allowance, fog, player fog handicap) in the existing combinations section; change the example months "Phone challenge" to "phone, 150 QSOs, Light fleet." and "Digital sprint" to "digital modes, 100 QSOs, first come, first served."; add or update `apps/web/src/web.test.tsx` assertions for these texts
- [X] T034 [P] In `apps/web/src/pages/Help.tsx` add one sentence on groups where modes are explained ("Organisers can count a whole group: phone (SSB, AM, FM and digital voice) or digital modes.")
- [X] T035 [P] Write `docs/decisions/0029-mode-groups.md` (context, decision: expand when written with `modeChoice` for wording, alternatives from research R1 and R2, consequences: RULES_VERSION 1.7.0, membership frozen per month, kit v0.10.0) and add it to `docs/decisions/README.md`
- [X] T036 [P] Update `docs/OPERATIONS.md` (the `--modes` / `set-modes` / `game.defaultRules` syntax and refusals from contracts/admin-cli.md, and the upload-again advice), `docs/ARCHITECTURE.md` (rules snapshot: `modeChoice`, expanded `modes`), `README.md` ("Optional rules": mode groups), and the api-v1 change log in `specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md` (text in contracts/api-changes.md)
- [X] T037 Add FR-1901 to FR-1913 to `docs/TRACEABILITY.md` with the tests that cover them (T003 to T032), keeping kit-side tests as plain text, not backticked paths (the traceability check treats backticked paths as files here); run `npm run traceability`
- [X] T038 [P] Add an e2e check to `tests/e2e/member-journey.spec.ts` (or a new `tests/e2e/mode-groups.spec.ts`): a phone month's rules panel shows "Phone only" and the coverage note, an upload of a mixed log counts the voice contacts, and the page passes the axe scan (*changed during implementation*: a new `tests/e2e/mode-groups.spec.ts` checks the rules panel on /help with the axe scan and the /options mode groups entry; upload counting is covered by the Worker and web tests)
- [X] T039 Search every file changed on this branch for em dashes and replace any found with "-" (FR-1913)
- [X] T040 Run the quickstart.md hand checks 1 to 9 against `npm run dev`, then `npm run ci:local`; every step must pass. Set **Status** in `specs/019-mode-groups/spec.md` to Implemented and record any change made during implementation in a "Changes during implementation" section, as spec 018 does

---

## Dependencies & execution order

### Phase dependencies

- **Setup (Phase 1)**: none. T001 needs radio-kit v0.10.0, which is tagged.
- **Foundational (Phase 2)**: after T001. Blocks every story.
- **US1 (Phase 3)**: after Phase 2. The MVP.
- **US2 (Phase 4)**: after T014 (the admin parse and prepare path). Its Worker test (T016) needs only Phase 2.
- **US3 (Phase 5)**: after Phase 2; independent of US1 and US2 (its tests build rules objects directly).
- **US4 (Phase 6)**: after T014 (shared admin parsing). Independent of US3.
- **Polish (Phase 7)**: after the stories it documents.

### Within each story

Tests first and failing, then the implementation that passes them, then the checkpoint.

### Parallel opportunities

- Phase 2: T002, T003, T004 and T006 touch different files.
- US1: T009 to T012 are four different test files.
- US3: T019 to T022 in parallel; then T025 and T026 in parallel after T023.
- US4: T027 to T029 in parallel.
- Polish: T033 to T036 and T038 in parallel.
- After Phase 2, US3 can run beside US1 and US2.

## Parallel example: User Story 1

```text
T009 apps/worker/test/imports.test.ts        agreement over every kit mode
T010 apps/worker/test/lifecycle.test.ts      creation from a group template
T011 packages/game-engine/test/scoring.test.ts  results follow the snapshot
T012 scripts/test/integration.test.ts        game prepare --modes phone
```

## Implementation strategy

### MVP first (User Story 1)

1. Phase 1 and Phase 2.
2. Phase 3 (US1). Stop and check: a phone month counts phone contacts in the preview, on the server and in replay.
3. Ship if wanted: pages still describe the month through `describeModes` on `modes`, which reads as a long list, so ship US3 with it before announcing groups to players.

### Incremental delivery

1. Setup and Foundational.
2. US1 and US3 together (counting and wording): the first release players see.
3. US2 (combinations and refusals).
4. US4 (mid-month changes and default rules).
5. Polish: Options page, Help, docs, ADR-0029, traceability, e2e.
