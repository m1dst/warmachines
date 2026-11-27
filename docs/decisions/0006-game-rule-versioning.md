# ADR-0006: Per-game immutable rules snapshots and semantic versions

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [001](../../specs/001-game-engine-maidenhead-and-scoring/spec.md), [006](../../specs/006-leaderboards-history-and-game-lifecycle/spec.md)

## Context
Fleet sizes, scoring and allowance are provisional and will change after balancing. Past results
must never change when the club changes its defaults.

## Decision
At creation each game copies the full rules (allowance, fleet, scoring, placement, grace period,
reveal policy, region, eligibility mask) into `games.rules_json`, together with `rulesVersion`,
`engineVersion` and a SHA-256 `rules_hash`. Club defaults live in `settings` and affect only
future games. The engine keeps the behaviour of every published `engineVersion`: a change of
semantics bumps the engine's major version and adds a dispatch branch instead of altering old
behaviour.

## Alternatives
- **Global config referenced by games**: retroactively changes history.
- **Rules versions in a separate table**: more joins with no benefit at this scale.

## Consequences
- Help pages show the *active game's* snapshot, not club defaults.
- `npm run admin -- settings set` validates rules before saving and warns that only future games
  change.
