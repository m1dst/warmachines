# Data Model: Frontend View Models

**Feature**: 005-game-board-and-member-experience | **Date**: 2026-11-27
**Source types**: API DTOs in `packages/shared/src/api.ts` (contract: [006 api-v1.md](../006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md)). Persistent storage is defined in [004 data-model.md](../004-player-identity-credentials-and-sessions/data-model.md); the browser persists nothing except the session cookie (set by the server) and the geographic-layer toggle preference.

View models live in `apps/web/src/model/*.ts` and are produced by pure mapper functions from DTOs (unit-tested).

## Session

```ts
// apps/web/src/model/session.ts
type SessionState =
  | { status: 'loading' }
  | { status: 'signedOut'; reason: 'missing' | 'expired' | 'revoked' }
  | { status: 'signedIn'; player: { id: number; callsign: string; displayName: string | null;
        aliases: string[]; deletionRequestedAt: string | null }; expiresAt: string };
```
Transitions: `loading → signedIn | signedOut` (from `GET /auth/me`); `signedIn → signedOut` (logout, any `401 UNAUTHENTICATED`); `signedOut → signedIn` (register/login/recover success).

## Routes

```ts
// apps/web/src/router.ts
type RouteName = 'welcome' | 'join' | 'signin' | 'recover' | 'upload' | 'board' | 'leaderboard'
               | 'history' | 'historyGame' | 'profile' | 'help' | 'notFound';
interface RouteDef { name: RouteName; pattern: string; auth: 'none' | 'required' | 'visibility'; title: string }
```
`auth: 'visibility'` = public unless `config.leaderboardVisibility === 'members'`. Full map: [contracts/ui-routes.md](contracts/ui-routes.md).

## Game summary and rules (for Welcome / Help)

```ts
// apps/web/src/model/game.ts
type GameState = 'scheduled' | 'active' | 'closed' | 'completed';
interface GameSummaryView {
  id: string;                 // 'YYYY-MM'
  monthLabel: string;         // 'November 2026'
  state: GameState;
  startsAt: string; endsAt: string; submissionClosesAt: string; finalisedAt: string | null;
  timeRemaining: { phase: 'untilStart' | 'untilEnd' | 'untilSubmissionClose' | 'none'; ms: number };
}
interface RulesView {         // every Help number comes from here (FR-523)
  qsoAllowance: number;
  fleet: { type: MachineType; name: string; length: number }[];
  hitPoints: number; destroyBonus: number;
  submissionGraceDays: number; revealFleetOnCompletion: boolean; noTouch: boolean;
  region: { id: string; name: string; west: number; north: number; cols: number; rows: number;
            east: number; south: number };
  rulesVersion: string; engineVersion: string; rulesHash: string;
}
type MachineType = 'tank' | 'artillery' | 'fighter' | 'missile' | 'command' | string; // unknown types use a generic silhouette
```

## Board

```ts
// apps/web/src/model/board.ts
type CellState = 'unplayed' | 'miss' | 'hit' | 'destroyed';
interface CellView {
  index: number;              // row-major, 0 = NW
  col: number; row: number;   // 0-based
  label: string;              // 'B3'
  locator: string;            // 'JO20'
  bounds: { west: number; south: number; east: number; north: number };
  state: CellState;
  blocked: boolean;           // mask says no machines may be placed here
  shot: { at: string; workedCallsign: string } | null;
  destroyedMachine: { ordinal: number; type: MachineType; name: string } | null;
  description: string;        // accessible name, see below
}
interface MachineStatusView { ordinal: number; type: MachineType; name: string; length: number;
                              destroyed: boolean; cells: number[] | null /* only when destroyed or revealed */ }
interface CountersView {
  allowance: number; ft8Used: number; ft8Remaining: number; eligibleTotal: number;
  onBoardValid: number; distinctShots: number; duplicates: number; missingLocator: number; outOfBoard: number;
}
interface BoardView {
  gameId: string; state: GameState; region: RulesView['region'];
  cells: CellView[];          // length = cols × rows
  machines: MachineStatusView[];
  counters: CountersView;
  score: number; hits: number; machinesDestroyed: number; rank: number | null; final: boolean;
  achievements: AchievementId[];
  computedAt: string;
}
type AchievementId = 'first_destroyed' | 'three_destroyed' | 'fleet_destroyed';
```

Mapping rules (`toBoardView(dto: PlayerGameStateDto, rules)`):

| Field | Rule |
|---|---|
| `state` | `destroyed` if cell ∈ a destroyed machine's cells; else `hit`/`miss` from `dto.shots`; else `unplayed` |
| `blocked` | `rules.mask.cells[index] === '0'` |
| `label` | column letter `A + col` + `(row + 1)` |
| `locator`, `bounds` | from region: `west + 2·col`, `north − row − 1` (engine helper from `packages/game-engine`) |
| counters | `ft8Used = consumed`, `ft8Remaining = remaining`, `distinctShots = uniqueShots`, `duplicates = duplicateSquare` |
| `description` | `"{label}, locator {locator}, {stateText}{, blocked}{, worked {call} {d MMMM yyyy HH:mm} UTC}{, {machine name} destroyed}"` |

Invariants: exactly `cols × rows` cells; a cell in `destroyed` state always has `destroyedMachine`; `shot` is non-null iff state ∈ {miss, hit, destroyed}; no `CellView` is ever built from unrevealed machine data (FR-517).

State precedence for display: `destroyed > hit > miss > unplayed`; `blocked` is an independent overlay flag.

## Leaderboard and history

```ts
// apps/web/src/model/leaderboard.ts
interface LeaderboardRowView {
  rank: number; tied: boolean;            // tied = another row has same rank
  displayName: string;                     // callsign, or 'Deleted player'
  deleted: boolean; isMe: boolean;
  points: number; shots: number; hits: number; destroyed: number; qsoCount: number;
  achievements: AchievementId[];
}
interface LeaderboardView { gameId: string; state: GameState; final: boolean; rows: LeaderboardRowView[];
                            total: number; restricted: boolean /* members-only and signed out */ }
interface HistoryItemView { gameId: string; monthLabel: string; state: GameState; playerCount: number;
                            winners: string[] | null /* null when hidden by visibility */; fleetRevealed: boolean }
interface FleetRevealView { gameId: string; seed: string; fleetCommitment: string; canonicalLayout: string;
                            machines: MachineStatusView[];
                            verification: 'pending' | 'verified' | 'failed' }
```

## Upload session (in-memory only)

```ts
// apps/web/src/upload/uploadController.ts
type UploadPhase = 'idle' | 'parsing' | 'preview' | 'confirmingReplace' | 'sending'
                 | 'paused-auth' | 'paused-error' | 'done';
interface UploadPreviewView { fileName: string; fileBytes: number; records: number;
  perMonth: { gameId: string; ft8: number; withLocator: number; potentialShots: number; open: boolean }[];
  errors: { code: string; count: number; example?: string }[] }
interface UploadSession {
  phase: UploadPhase; importToken: string /* UUID */; mode: 'merge' | 'replace';
  batches: { index: number; records: number; status: 'pending' | 'sent' | 'confirmed' | 'failed' }[];
  totals: { inserted: number; duplicates: number; rejected: number; shotsGained: number };
  error: ApiError | null;
}
```
Transitions: `idle → parsing → preview → (confirmingReplace →) sending → done`; `sending → paused-auth` on `401` → `sending` after sign-in (resume at first non-confirmed batch); `sending → paused-error` on network/`5xx` after retries → `sending` on retry.

## Errors

```ts
// apps/web/src/api/client.ts
interface ApiError { status: number; code: ErrorCode | 'NETWORK_ERROR'; message: string;
                     details?: Record<string, unknown>; requestId?: string }
```
`ErrorCode` is imported from `packages/shared/src/errors.ts`; UI copy in `apps/web/src/api/errorMessages.ts` (`Record<ErrorCode | 'NETWORK_ERROR', {message, action}>`).
