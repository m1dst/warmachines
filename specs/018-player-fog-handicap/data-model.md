# Data model: Fog handicap for individual players

Decisions are in [research.md](research.md). Types extend those of spec 017 ([017 data-model.md](../017-fog-of-war/data-model.md)).

## Database (migration `0007_fog_handicap.sql`)

```sql
-- Fog handicap (spec 018, ADR-0028). Changes what a player is shown, never a result.
ALTER TABLE players ADD COLUMN fog_handicap TEXT CHECK (fog_handicap IN ('fog', 'thick'));  -- NULL: none
ALTER TABLE players ADD COLUMN fog_handicap_set_at INTEGER;                                  -- epoch seconds, NULL when none
-- The handicap in force when the month was finalised; written once by the finalise statement.
ALTER TABLE game_results ADD COLUMN fog_handicap TEXT;
```

Rollback (research R2): remove every handicap, then a later migration drops the three columns. No result depends on them.

| Column | Written by | Read by |
|---|---|---|
| `players.fog_handicap`, `fog_handicap_set_at` | `player handicap` (admin CLI); cleared by `player delete` | `/me` routes, live leaderboard, finalise statement, `player list/show` |
| `game_results.fog_handicap` | the finalise `UPDATE` in `maybeFinalise`, beside `display_callsign` | final leaderboard, `/me` after finalisation, certificates, public player boards |

## Fog handicap (derived types)

```ts
// packages/shared/src/api.ts
/** A player's fog handicap (spec 018): 017's strengths, applied to one player. */
export type FogHandicap = FogMode;   // 'fog' | 'thick'
```

```ts
// apps/worker/src/services/fog.ts
/** Thick beats fog beats none. */
export function strongerFog(a: FogMode | null, b: FogMode | null): FogMode | null;
/** The handicap in force for this month: the player's current one until finalisation, then none. */
export function handicapFog(g: Pick<GameRow, 'finalised_at'>, handicap: FogHandicap | null): FogMode | null;
/** What this player's own view uses (research R3). */
export function effectiveFog(g: GameRow, rules: GameRules, handicap: FogHandicap | null): FogMode | null;
```

| Month fog (in force) | Player's handicap | Effective fog for the player | Others |
|---|---|---|---|
| none | none | none | month |
| none | fog | fog | none |
| none | thick | thick | none |
| fog | thick | thick | fog |
| thick | any | thick | thick |
| any, month finalised | any | none | none |

## API types (changes)

```ts
interface PlayerGameState {
  // ...existing
  /** The player's own `game` uses the effective fog: `game.fog`, `game.rules.mask`, `game.rulesHash`. */
  game: GameDetail;
  /**
   * The player's fog handicap for this month (spec 018): their current one while the month is open,
   * the one in force at finalisation afterwards. Null: none.
   */
  handicap: FogHandicap | null;      // new
}

interface LeaderboardEntry {
  // ...existing (017 made the result fields nullable)
  /** Shown as a badge (FR-1809). Live months: current; finalised months: at finalisation. */
  handicap: FogHandicap | null;      // new
}

interface PublicPlayerBoard {
  // ...existing
  handicap: FogHandicap | null;      // new, from the finalisation snapshot
}

interface Principal {
  // ...existing (GET /auth/me)
  /** The signed-in player's current fog handicap, so pages drawn from public data can fog the board (research R3). */
  fogHandicap?: FogHandicap | null;  // new; optional in the type because radio-kit builds the principal (changed during implementation)
}

interface CertificateResponse {
  // ...existing
  /** The certificate says the battle was played under this handicap. */
  handicap: FogHandicap | null;      // new, from the finalisation snapshot
}
```

### Leaderboard entry for a thick-handicapped player (live month)

| Field | Value |
|---|---|
| `rank`, `score`, `uniqueShots`, `hits`, `machinesDestroyed`, `qsosToFinalScore`, `lastScoringAt` | `null` |
| `achievements` | `[]` |
| `callsign`, `consumedQsos`, `shotsFired` | as today |
| `handicap` | `'thick'` |

Order: ranked entries (ranked among themselves), then withheld entries by callsign.

## Browser state

| Key | Value | Purpose |
|---|---|---|
| `wm.fogCleared.<gameId>` | `'1'` | Unchanged from 017: the fog lift played once in this browser. Also covers a handicap fog lifting, because a player's board for a month has one lift whichever fog it was |
