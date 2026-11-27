# Contract: Game Engine and Shared Normalisation Public API

Stable public surface of `@wm/shared` and `@wm/game-engine` (re-exported from each `src/index.ts`).
All functions are pure and synchronous; none throw for invalid *data* (they return result objects);
they throw `EngineError` only for programmer errors or unsupported versions. Breaking changes to
this contract require a major `ENGINE_VERSION` bump (ADR-0006).

## @wm/shared

```ts
// types.ts
export type StationSource = 'station_callsign' | 'operator' | 'assumed';
export type SupportedBand = '2190m'|'630m'|'160m'|'80m'|'60m'|'40m'|'30m'|'20m'|'17m'|'15m'|'12m'|'10m'|'6m'|'4m'|'2m'|'1.25m'|'70cm'|'23cm';
export type CellLabel = string; // e.g. "B3"
export type RejectionReason =
  'NOT_FT8'|'INVALID_CALL'|'INVALID_DATETIME'|'INVALID_BAND'|'STATION_MISMATCH'|'OUTSIDE_GAME_WINDOW';

export interface RawQso {
  call?: string; stationCallsign?: string; operator?: string; qsoDate?: string; timeOn?: string;
  mode?: string; submode?: string; band?: string; freq?: string; gridsquare?: string;
}
export interface NormalisedQso {
  stationCallsign: string; stationBase: string; stationSource: StationSource;
  workedCall: string; qsoAt: string; band: SupportedBand; mode: 'FT8';
  locator: string | null; fingerprint: string;
}
export interface PlayerIdentity { callsign: string; aliases: readonly string[] }
export interface PlacedMachine { ordinal: number; type: string; name: string; length: number; cells: CellLabel[] }
export interface Fleet { machines: PlacedMachine[] }

// callsign.ts
export function normaliseCallsign(input: string | undefined): string | null; // trim+upper; null if empty
export function isValidCallsign(call: string): boolean;                     // FR-109
export function baseCallsign(call: string): string | null;                  // FR-109 designator stripping

// time.ts
export function parseQsoDateTime(qsoDate?: string, timeOn?: string): string | null; // ISO "YYYY-MM-DDTHH:MM:SSZ"; HHMM → :00

// mode.ts
export function normaliseMode(mode?: string, submode?: string): 'FT8' | null;   // C-6

// band.ts
export const SUPPORTED_BANDS: readonly SupportedBand[];
export function bandFromFreq(freqMHz: string): SupportedBand | null;
export function normaliseBand(band?: string, freq?: string): SupportedBand | null; // BAND wins, else FREQ

// station.ts
export function resolveStation(raw: Pick<RawQso,'stationCallsign'|'operator'>, player: PlayerIdentity):
  { stationCallsign: string; stationBase: string | null; source: StationSource };
export function stationMatches(stationBase: string | null, source: StationSource, player: PlayerIdentity): boolean;

// fingerprint.ts
export function qsoFingerprint(q: { stationBase: string; workedCall: string; qsoAt: string; band: string; mode: string }): string;
export function preferLocator(a: string | null, b: string | null): string | null; // valid > null, then lexicographic min
export function mergeDuplicate(a: NormalisedQso, b: NormalisedQso): NormalisedQso; // same fingerprint; deterministic, commutative

// qso.ts — full normalisation (no game window check)
export type NormaliseResult = { ok: true; qso: NormalisedQso } | { ok: false; reason: Exclude<RejectionReason,'OUTSIDE_GAME_WINDOW'> };
export function normaliseQso(raw: RawQso, player: PlayerIdentity): NormaliseResult;

// canonical-json.ts / sha256.ts
export function canonicalJson(value: unknown): string;
export function sha256Hex(input: string): string; // UTF-8 encoded input, lower-case hex
```

## @wm/game-engine

```ts
// version.ts
export const ENGINE_VERSION: string;          // "1.0.0"
export const SUPPORTED_ENGINE_MAJOR: readonly number[]; // [1]

// errors
export class EngineError extends Error { code: 'UNSUPPORTED_ENGINE_VERSION' | 'INVALID_RULES' | 'INVALID_INPUT'; details?: unknown }
export interface ValidationIssue { path: string; code: string; message: string }
export type Validation = { ok: true } | { ok: false; issues: ValidationIssue[] };

// region.ts
export interface RegionDefinition { id: string; name: string; west: number; north: number; cols: number; rows: number }
export const DEFAULT_REGION: RegionDefinition; // central-europe-v1
export function validateRegion(r: RegionDefinition): Validation;
export function cellLabel(region: RegionDefinition, col: number, row: number): CellLabel;
export function parseCellLabel(region: RegionDefinition, label: CellLabel): { col: number; row: number } | null;
export function cellBounds(region: RegionDefinition, label: CellLabel): { west: number; south: number; east: number; north: number };
export function allCells(region: RegionDefinition): CellLabel[]; // row-major from NW

// maidenhead.ts
export function isValidLocator(locator: string | null | undefined): boolean;            // 4/6/8, trimmed, case-insensitive
export function normaliseLocator(locator: string | null | undefined): string | null;      // upper-case or null
export function locatorToCell(region: RegionDefinition, locator: string):
  { status: 'invalid' } | { status: 'off_board'; square: string } | { status: 'on_board'; square: string; cell: CellLabel };
export function cellToLocator(region: RegionDefinition, label: CellLabel): string;          // 4-char

// mask.ts
export interface EligibilityMask { id: string; regionId: string; version: number; cells: string; method: string; generatedAt: string; notes: Record<CellLabel,string> }
export function validateMask(mask: EligibilityMask, region: RegionDefinition): Validation;
export function isDeployable(mask: EligibilityMask, region: RegionDefinition, label: CellLabel): boolean;

// rules.ts
export interface MachineSpec { type: string; name: string; length: number }
export interface RulesSnapshot {
  rulesVersion: string; engineVersion: string; qsoAllowance: number; fleet: MachineSpec[];
  scoring: { hitPoints: number; destroyBonus: number }; placement: { noTouch: boolean };
  submissionGraceDays: number; revealFleetOnCompletion: boolean; region: RegionDefinition; mask: EligibilityMask;
}
export const DEFAULT_RULES: Omit<RulesSnapshot,'region'|'mask'>;
export function validateRules(r: RulesSnapshot): Validation;   // FR-127, collects all issues
export function rulesHash(r: RulesSnapshot): string;           // sha256Hex(canonicalJson(r))

// eligibility.ts
export interface GameWindow { gameId: string; startsAt: string; endsAt: string }
export function evaluateEligibility(raw: RawQso, window: GameWindow, player: PlayerIdentity): NormaliseResult | { ok: false; reason: 'OUTSIDE_GAME_WINDOW' };

// selection.ts
export function compareQsos(a: NormalisedQso, b: NormalisedQso): number;          // FR-116
export function dedupeQsos(qsos: readonly NormalisedQso[]): NormalisedQso[];      // FR-115, sorted
export function selectConsumed(qsos: readonly NormalisedQso[], allowance: number): { consumed: NormalisedQso[]; eligibleTotal: number };

// scoring.ts / achievements.ts
export type Outcome = 'missing_locator' | 'out_of_board' | 'duplicate_square' | 'miss' | 'hit';
export interface ConsumedQso { index: number; fingerprint: string; qsoAt: string; locator: string | null; cell: CellLabel | null; outcome: Outcome; points: number; destroyed?: string }
export interface PlayerResult {
  playerId: string; score: number; hits: number; machinesDestroyed: number; uniqueShots: number;
  consumed: number; eligibleTotal: number; remaining: number;
  counters: { missingLocator: number; outOfBoard: number; duplicateSquare: number; onBoardValid: number };
  qsosToFinalScore: number | null; lastScoringAt: string | null;
  cells: { cell: CellLabel; outcome: 'hit' | 'miss'; qsoAt: string }[];
  destroyed: { type: string; qsoAt: string }[];
  achievements: { id: 'first_destroyed' | 'three_destroyed' | 'fleet_destroyed'; qsoAt: string }[];
  engineVersion: string;
}
export function scorePlayer(consumed: readonly NormalisedQso[], rules: RulesSnapshot, fleet: Fleet): { log: ConsumedQso[]; result: Omit<PlayerResult,'playerId'|'eligibleTotal'|'engineVersion'> };

// replay.ts
export interface PlayerInput { playerId: string; callsign: string; qsos: readonly NormalisedQso[] } // already eligible for the game
export function computePlayerResult(input: PlayerInput, rules: RulesSnapshot, fleet: Fleet): PlayerResult;
export function replayGame(input: { rules: RulesSnapshot; fleet: Fleet; players: readonly PlayerInput[] }): { results: PlayerResult[]; ranking: RankingEntry[]; engineVersion: string };
export function serialiseResults(r: ReturnType<typeof replayGame>): string; // canonicalJson; players sorted by playerId

// ranking.ts
export interface RankingEntry { playerId: string; callsign: string; rank: number; score: number; machinesDestroyed: number; hits: number; qsosToFinalScore: number | null; lastScoringAt: string | null }
export function rankPlayers(rows: readonly (PlayerResult & { callsign: string })[]): RankingEntry[]; // excludes eligibleTotal = 0
```

## Behavioural guarantees

| Guarantee | Requirement |
|---|---|
| `locatorToCell(DEFAULT_REGION,'JO31').cell === 'C2'` | FR-105/106 |
| `replayGame` output independent of `players` and `qsos` order | FR-126 |
| `computePlayerResult` never reads clock/random/network | FR-131 |
| `replayGame` throws `EngineError('UNSUPPORTED_ENGINE_VERSION')` if `rules.engineVersion` major ∉ `SUPPORTED_ENGINE_MAJOR` | FR-129 |
| No parameter accepts scores/hits/ranks | FR-132 |
