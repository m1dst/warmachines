# Data model: Fog and thick fog

No database change. Everything here is in `packages/shared/src/api.ts` (types sent over the API) and `packages/game-engine` (pure functions). Decisions are in [research.md](research.md).

## Rules (stored, frozen with the month)

```ts
interface GameRules {
  // ...existing fields
  /**
   * Fog (spec 017, ADR-0027): until the month is finalised, the map and the mask are not sent.
   * 'thick' also withholds every result (hits, scores, ranks). Absent means no fog.
   */
  fog?: 'fog' | 'thick';
}
```

- Validation: `undefined`, `'fog'` or `'thick'`; anything else is `RulesError('fog must be "fog" or "thick"')`.
- `RULES_VERSION` 1.5.0 → 1.6.0. `ENGINE_VERSION` unchanged.
- Covered by the rules hash like every field.

## Fog state (derived, never stored)

```ts
type FogMode = 'fog' | 'thick';
/** In force until the month is finalised (research R3). */
function fogMode(g: GameRow, rules: GameRules): FogMode | null;
```

| Month | `finalised_at` | `fogMode` |
|---|---|---|
| `fog` absent | any | `null` |
| `fog: 'fog'` or `'thick'` | `null` (scheduled, active or in grace) | the rule's value |
| `fog: 'fog'` or `'thick'` | set | `null` (cleared) |

## Public rules

```ts
/** The rules as sent to players and visitors. */
type PublicGameRules = Omit<GameRules, 'mask'> & {
  /** Null while fog is in force (spec 017). */
  mask: EligibilityMask | null;
};

interface GameDetail extends GameSummary {
  rules: PublicGameRules;          // was GameRules
  /** Null while a hidden fleet is secret or fog is in force. */
  rulesHash: string | null;
  /** The fog in force now, or null (none, or cleared). */
  fog: FogMode | null;             // new
  // ...unchanged
}
```

`GameDetail.rules.fog` always carries the month's setting (so pages can say "this month was foggy" after it clears). `GameDetail.fog` says whether the fog is in force now.

## Board cells

```ts
type CellState = 'unplayed' | 'miss' | 'hit' | 'destroyed' | 'fired';   // 'fired': thick fog only
```

| Field | No fog | Fog | Thick fog |
|---|---|---|---|
| `state` | as today | as today | `'fired'` if the player has any on-board contact on the square, else `'unplayed'` |
| `blocked` | from mask | `false` | `false` |
| `shotAt`, `shotBy` | as today | as today | the player's first contact on the square |
| `machineType`, `machineName`, `claimedBy`, `claimedAt`, `hitBy`, `damage` | as today | as today | never present |

## Player state (`GET /me/games/:id`)

```ts
interface PlayerCounters {
  // unchanged: eligibleQsos, consumedQsos, remainingAllowance, onBoardContacts,
  //            missingLocator, outOfBoard, lateUploads
  uniqueShots: number | null;              // null in thick fog
  duplicateSquareContacts: number | null;  // null in thick fog
  takenSquares: number | null;             // null in thick fog
  hits: number | null;                     // null in thick fog
  machinesDestroyed: number | null;        // null in thick fog
  score: number | null;                    // null in thick fog
}
```

In thick fog, `PlayerGameState` also has: `destroyed: []`, every `fleetStatus[].destroyed: false` (and the list empty if the fleet is also hidden), `achievements: []`, `qsosToFinalScore: null`, `lastScoringAt: null`, `rank: null`, `bestContact: null`, `fleetDestroyedAt: null`.

## Leaderboard (`GET /games/:id/leaderboard`)

```ts
interface LeaderboardResponse {
  // ...existing
  /** Thick fog in force: entries carry no results (spec 017). */
  fogged: boolean;                          // new
}

interface LeaderboardEntry {
  rank: number | null;                      // null in thick fog
  callsign: string;
  score: number | null;                     // null in thick fog
  uniqueShots: number | null;               // null in thick fog
  hits: number | null;                      // null in thick fog
  machinesDestroyed: number | null;         // null in thick fog
  consumedQsos: number;
  /** Contacts that landed on the board: "shots fired" (research R6). */
  shotsFired: number;                       // new, always present
  qsosToFinalScore: number | null;         // null in thick fog (when the last point was scored is a hit)
  lastScoringAt: string | null;             // null in thick fog
  achievements: Achievement[];              // [] in thick fog
}
```

In thick fog, entries are sorted by callsign.

## Other responses in thick fog

- `POST /me/games/:id/rebuild` → `{ gameId, rebuilt, verified, score: null }`.
- `GET /me/export` → `results[]` leaves out the rows of games whose thick fog is in force, and the export's `note` says so.

## Engine functions (pure)

```ts
// packages/game-engine/src/fog.ts
/** The board as a thick-fogged player may see it: fired or unplayed, nothing else. */
export function thickFogBoard(outcomes: readonly QsoOutcome[], rules: GameRules): BoardCell[];
/** Clears every `blocked` flag (fog and thick fog). */
export function unmaskBoard(cells: readonly BoardCell[]): BoardCell[];
/** Counters with every hit-dependent value nulled (research R5). */
export function thickFogCounters(result: PlayerResult): PlayerCounters;
```

`thickFogBoard` takes the outcomes and the rules only, so its output cannot depend on the fleet. The property test checks this (research R9).

## Browser state

| Key | Value | Purpose |
|---|---|---|
| `wm.fogCleared.<gameId>` | `'1'` | The fog-lifting animation has played in this browser (FR-1710) |
