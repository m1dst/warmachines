# ADR-0014: Configurable counting modes, and changing them in a running game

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
- **Changing a running game.** `npm run admin -- game set-modes <YYYY-MM> <all|MODE,...>` is the
  only way to change a game's rules after creation. It applies to games that are not yet
  completed, requires typed confirmation, leaves the fleet and its published commitment untouched,
  writes the new rules snapshot and rules hash, deletes stored QSOs in modes that no longer count,
  recomputes every player's result, and writes a `game.set_modes` audit entry with the old and new
  modes and rules hashes. Completed games can never change.
- Constitution amended to v1.1.0 (MINOR: Principle IV gains this one exception).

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
