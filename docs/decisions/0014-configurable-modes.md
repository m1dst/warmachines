# ADR-0014: Configurable counting rules (modes, locator), and changing them in a running game

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [001](../../specs/001-game-engine-maidenhead-and-scoring/spec.md), [003](../../specs/003-adif-parsing-and-chronological-imports/spec.md), [006](../../specs/006-leaderboards-history-and-game-lifecycle/spec.md), [007](../../specs/007-organiser-operations-and-data-recovery/spec.md)

## Context
War Machines launched as an FT8-only competition (clarification C-6): only `MODE=FT8`, or
`MODE=MFSK` with `SUBMODE=FT8`, counted, and the import pipeline rejected everything else. The
product owner decided on 2026-11-27 that contacts in any mode should count, that organisers should
still be able to restrict modes later, and that the change should also apply to the November 2026
game, which was already running with an FT8-only rules snapshot. Constitution v1.0.1 Principle IV
froze every game's rules at creation, so the last part needed an explicit, narrow exception.
The same day the product owner also decided that contacts without a locator should not count at
all: they never fired a shot, but they used up allowance, which matters more once phone and CW
logs (often without grids) count.

## Decision
- **Rules field.** `GameRules.modes` is `"all"` or a list of normalised ADIF modes (e.g.
  `["FT8", "FT4"]`). New games default to `"all"`, including when the stored default-rules template
  predates the field. A snapshot **without** `modes` means FT8 only, so every game created before
  this change replays exactly as before. `RULES_VERSION` 1.1.0.
- **Normalised mode.** Upper-cased ADIF `MODE`; `MFSK` with a `SUBMODE` is identified by the
  submode (`MFSK/FT8` is `FT8`, `MFSK/FT4` is `FT4`), so existing FT8 fingerprints do not change.
  Empty or malformed modes are rejected (`INVALID_MODE`).
- **Enforcement.** The browser preview and the Worker store only QSOs whose mode the target month
  counts (`MODE_NOT_ALLOWED` otherwise), before the earliest-N allowance cap. Scoring also skips
  non-counting modes, so rebuild, replay and verification apply the same rule. Each QSO's real mode
  is now stored (`qsos.mode`, previously always `FT8`).
- **Locator rule.** `GameRules.locatorRequired: true` excludes contacts without a valid locator
  before the allowance cap (no shot, no allowance); they are still reported in the missing-locator
  counter. New games default to `true`; a snapshot without the field keeps the old behaviour
  (they use allowance). The browser caps the contacts that can count and sends at most `allowance`
  of the others, so the counter stays informative without unbounded uploads.
- **Band rule.** `GameRules.bands` is `"all"` or a list of ADIF bands; absent means all bands (so
  older games are unaffected). It is applied like the mode rule. It can be chosen per month
  (`game prepare <YYYY-MM> --bands 20m`) and changed with `game set-bands` only **before** the month
  starts (constitution v1.2.0), not during it.
- **Changing a running game.** `npm run admin -- game set-modes <YYYY-MM> <all|MODE,...>` and
  `game require-locator <YYYY-MM> <yes|no>` are the only ways to change a game's rules after
  creation. They apply only to games that are not yet completed, require typed confirmation, leave
  the fleet and its published commitment untouched, write the new rules snapshot and rules hash,
  delete stored QSOs in modes that no longer count, recompute every player's result, and write a
  `game.set_modes` / `game.set_locator_rule` audit entry with the old and new values and rules
  hashes. Completed games can never change.
- Constitution amended to v1.1.0 (MINOR: Principle IV gains this one exception, covering these two
  counting rules only).

## Alternatives
- **Only change future games.** Keeps the original guarantee intact, but the product owner wanted
  November to count every mode.
- **Store every mode and filter only at scoring.** Simpler to amend later, but stores contacts that
  do not count, against the data-minimisation principle.
- **Allow any rule to change mid-game.** Rejected: scoring, fleet and region changes would make
  results incomparable and could invalidate the fleet commitment.

## Consequences
- After widening a running game's modes, players must upload their logs again: contacts in the
  newly counted modes were never sent before. Re-uploads are idempotent.
- Because the allowance takes the earliest N QSOs, newly counted earlier contacts can push later
  ones out, so a player's score in the amended month can go down as well as up.
- A game's public rules hash changes when its modes are amended; the audit log records why and
  when, and `game verify` keeps passing because replay uses the stored snapshot.
