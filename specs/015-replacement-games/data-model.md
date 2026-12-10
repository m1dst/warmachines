# Data model: Replacement games

See [research.md](research.md) R1 and R2 for the reasoning.

## Game (table `games`, rebuilt by migration 0005)

| Field | Change | Notes |
|---|---|---|
| `id` | CHECK widened | `YYYY-MM` (a month's first game, unchanged) or `YYYY-MM` + one letter `b` to `i` (replacement, game 2 to 9 of that month). |
| `starts_at` | meaning widened | Month start for a first game; the replacement moment for a replacement. |
| `ends_at` | may be shortened once | Set to the replacement moment when the game is replaced. Otherwise the month end. |
| `submission_closes_at` | may be shortened once | Set to the replacement moment when replaced (no further uploads). Otherwise `ends_at` plus grace days. |
| `replaces_game_id` | **new**, nullable, `REFERENCES games (id)` | Set only on a replacement: the game it replaced. Unique when not null (one successor per game). |
| all other columns | unchanged | Rules snapshot, hashes, seed, commitment, finalisation, reveal. |

Derived (not stored):

- **sequence**: 1 for `YYYY-MM`, 2 for suffix `b`, and so on.
- **endedEarly**: `ends_at` < the end of its calendar month.
- **replacedByGameId**: the game whose `replaces_game_id` is this game.

### Validation rules

- A replacement's id month equals the month containing its `starts_at`, and its `ends_at` equals that month's end (no cross-month replacements).
- Windows of games in the same month do not overlap: `old.ends_at = new.starts_at`.
- Only a game that is not finalised and has `starts_at <= now < ends_at` can be replaced (FR-1514).
- The next suffix is one more than the highest existing in the month; refused after `i`.

### State transitions

```text
first game:   scheduled -> active -> closed -> completed           (unchanged)
replaced:     active --(game replace at T)--> completed            (ends_at = submission_closes_at = finalised_at = T)
replacement:  created active at T -> closed at month end -> completed after grace (cron)
```

## Tables rebuilt but otherwise unchanged

`machines`, `qsos`, `game_results` and `game_summaries` are rebuilt by migration 0005 with identical columns, keys, indexes and rows, only so their foreign keys survive the `games` rebuild (R2). `qsos.game_id`, `game_results.game_id` and `game_summaries.game_id` hold either id form; a contact's `game_id` is the open game whose window contains `qso_at` at upload time.

## Audit entries

| Action | Subject | Details |
|---|---|---|
| `game.replace` | old game id | `{ replacement, at, rulesHash, commitment, note? }` |
| `game.finalise` | old game id | as today, with `early: true, replaced: true` |
| `game.create` | new game id | as today, with `replaces` |
