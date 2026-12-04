/**
 * Typed contracts for /api/v1. The authoritative human-readable contract is
 * specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md; keep both in sync.
 */
import type { QsoInput, QsoRejectReason } from '@sdarc/radio-kit/ham';

export const API_PREFIX = '/api/v1';
export const MAX_IMPORT_RECORDS_PER_BATCH = 500;
export const MAX_IMPORT_BATCHES = 40;
export const MAX_REQUEST_BYTES = 256 * 1024;

// ---------------------------------------------------------------------------
// Shared game shapes (public — contain no hidden fleet information)
// ---------------------------------------------------------------------------

export interface RegionDefinition {
  id: string;
  name: string;
  /** Western edge in degrees (multiple of 2 offset from -180). */
  west: number;
  /** Northern edge in degrees (integer). */
  north: number;
  cols: number;
  rows: number;
}

export interface EligibilityMask {
  id: string;
  regionId: string;
  version: number;
  /** rows×cols characters, row-major from the north-west corner; '1' eligible, '0' blocked. */
  cells: string;
  method: string;
  generatedAt: string;
  /** Optional per-cell review notes keyed by cell label (e.g. "B3"). */
  notes?: Record<string, string>;
}

export interface MachineSpec {
  type: string;
  name: string;
  length: number;
}

export interface GameRules {
  rulesVersion: string;
  engineVersion: string;
  qsoAllowance: number;
  /**
   * Modes that count (C-6, revised 2026-11-27): "all", or a list of normalised ADIF modes such as
   * ["FT8", "FT4"]. Absent in snapshots created before this field existed, which means FT8 only.
   */
  modes?: 'all' | string[];
  /** Bands that count: "all" or a list such as ["20m"]. Absent means all bands. */
  bands?: 'all' | string[];
  /**
   * true: contacts without a valid locator are ignored (no shot, no allowance used). Absent or
   * false (snapshots created before 2026-11-27): they use allowance but never fire a shot.
   */
  locatorRequired?: boolean;
  /**
   * 'shared' ("first come, first served", ADR-0016): the first contact by QSO time to hit a machine
   * square claims it for everyone. Absent or 'individual': every player hunts the fleet separately.
   */
  hitMode?: 'individual' | 'shared';
  fleet: MachineSpec[];
  scoring: { hitPoints: number; destroyBonus: number };
  placement: { noTouch: boolean };
  submissionGraceDays: number;
  revealFleetOnCompletion: boolean;
  region: RegionDefinition;
  mask: EligibilityMask;
}

export type GameState = 'scheduled' | 'active' | 'closed' | 'completed';

export interface GameSummary {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string;
  submissionClosesAt: string;
  state: GameState;
  finalisedAt: string | null;
  fleetRevealed: boolean;
  playerCount: number;
}

export interface GameDetail extends GameSummary {
  rules: GameRules;
  rulesHash: string;
  engineVersion: string;
  /** SHA-256 commitment to the secret fleet published at creation. */
  fleetCommitment: string;
  /** Organiser changes to this game's counting rules after it was created, oldest first (ADR-0014). */
  rulesChanges: RulesChange[];
}

/** One audited change to a running game's counting rules (`game set-modes` / `game require-locator`). */
export interface RulesChange {
  at: string;
  rule: 'modes' | 'locatorRequired';
  /** Previous value; null means the field was absent (FT8 only / locator not required). */
  from: 'all' | string[] | boolean | null;
  to: 'all' | string[] | boolean;
}

export interface RevealedMachine {
  ordinal: number;
  type: string;
  name: string;
  length: number;
  cells: number[];
}

export interface FleetRevealResponse {
  gameId: string;
  seed: string;
  fleetCommitment: string;
  machines: RevealedMachine[];
}

export type Achievement = 'first_destroyed' | 'three_destroyed' | 'fleet_destroyed';

export interface LeaderboardEntry {
  rank: number;
  callsign: string;
  score: number;
  uniqueShots: number;
  hits: number;
  machinesDestroyed: number;
  consumedQsos: number;
  qsosToFinalScore: number | null;
  lastScoringAt: string | null;
  achievements: Achievement[];
}

export interface LeaderboardResponse {
  game: GameSummary;
  provisional: boolean;
  entries: LeaderboardEntry[];
  generatedAt: string;
}

export interface PublicConfig {
  clubName: string;
  /** Same-origin URL of the club's logo (setting `club.logo`), or null when none is set. */
  clubLogoUrl: string | null;
  /** The club's own website (setting `club.url`); the club logo links to it. Null when not set. */
  clubUrl: string | null;
  /** Whether square details show recent on-air activity from PSKReporter (setting `activity.pskreporter`). */
  activityEnabled: boolean;
  /** Whether boards offer the live heatmap, fed in the browser from PSKReporter's MQTT feed (setting `activity.live`, ADR-0017). */
  liveActivityEnabled: boolean;
  installationId: string;
  registrationMode: 'open' | 'allowlist' | 'closed';
  leaderboardVisibility: 'public' | 'members';
  turnstileSiteKey: string | null;
  currentGameId: string;
  /** Games currently accepting imports (current month, and previous month during grace). */
  openGames: { id: string; startsAt: string; endsAt: string; submissionClosesAt: string; qsoAllowance: number }[];
  apiVersion: 'v1';
  limits: { maxRecordsPerBatch: number; maxBatches: number; maxRequestBytes: number };
}

// ---------------------------------------------------------------------------
// Player state
// ---------------------------------------------------------------------------

export type CellState = 'unplayed' | 'miss' | 'hit' | 'destroyed';

export interface BoardCell {
  index: number;
  label: string;
  square: string;
  state: CellState;
  /** Machines may not be deployed here (mask). Shots here are always misses. */
  blocked: boolean;
  /** Only for destroyed cells. */
  machineType?: string;
  machineName?: string;
  shotAt?: string;
  shotBy?: string;
  /** Shared-hits months: callsign of the player whose hit claimed this square, when it is not yours. */
  claimedBy?: string;
  claimedAt?: string;
}

export interface PlayerCounters {
  eligibleQsos: number;
  consumedQsos: number;
  remainingAllowance: number;
  onBoardContacts: number;
  uniqueShots: number;
  duplicateSquareContacts: number;
  missingLocator: number;
  outOfBoard: number;
  /** Contacts with squares another player had already hit (shared-hits months; else 0). */
  takenSquares: number;
  hits: number;
  machinesDestroyed: number;
  score: number;
}

export interface DestroyedMachine {
  ordinal: number;
  type: string;
  name: string;
  length: number;
  cells: number[];
  destroyedAt: string;
}

export interface PlayerGameState {
  game: GameDetail;
  counters: PlayerCounters;
  cells: BoardCell[];
  destroyed: DestroyedMachine[];
  fleetStatus: { ordinal: number; type: string; name: string; length: number; destroyed: boolean }[];
  achievements: Achievement[];
  qsosToFinalScore: number | null;
  lastScoringAt: string | null;
  rank: number | null;
  recalculatedAt: string | null;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export interface Principal {
  playerId: number;
  callsign: string;
  aliases: string[];
  status: 'active' | 'suspended';
  sessionExpiresAt: string;
}

export interface MeResponse {
  authenticated: boolean;
  principal: Principal | null;
}

export interface RegisterRequest {
  callsign: string;
  turnstileToken?: string;
}

export interface KeyIssuedResponse {
  principal: Principal;
  /** Shown exactly once. */
  accessKey: string;
}

export interface LoginRequest {
  callsign: string;
  accessKey: string;
}

export interface RecoverRequest {
  callsign: string;
  recoveryCode: string;
}

export interface LogoutRequest {
  all?: boolean;
}

// ---------------------------------------------------------------------------
// Imports
// ---------------------------------------------------------------------------

export type ImportMode = 'merge' | 'replace';

export interface ImportBatchRequest {
  importToken: string;
  batchIndex: number;
  batchCount: number;
  mode: ImportMode;
  /** Required in replace mode: game ids whose QSOs this import fully replaces. */
  replaceGames?: string[];
  /** Optional source description, e.g. file name (truncated, for the import history). */
  source?: string;
  records: QsoInput[];
}

export interface ImportRejection {
  index: number;
  reason: QsoRejectReason;
}

export interface ImportStatus {
  id: string;
  importToken: string;
  mode: ImportMode;
  status: 'receiving' | 'completed';
  source: string | null;
  batchCount: number;
  batchesReceived: number[];
  recordsReceived: number;
  recordsAccepted: number;
  recordsDuplicate: number;
  recordsRejected: number;
  recordsRemoved: number;
  affectedGames: string[];
  createdAt: string;
  completedAt: string | null;
}

export interface ImportBatchResponse {
  import: ImportStatus;
  batch: { index: number; accepted: number; duplicate: number; rejected: number; alreadyReceived: boolean };
  rejections: ImportRejection[];
  results: { gameId: string; score: number; consumedQsos: number; uniqueShots: number; hits: number; machinesDestroyed: number }[];
}

export interface QsoSummaryItem {
  gameId: string;
  workedCallsign: string;
  qsoAt: string;
  band: string;
  mode: string;
  locator: string | null;
  stationCallsign: string;
  stationSource: string;
}

export interface MyQsosResponse {
  gameId: string;
  total: number;
  qsos: QsoSummaryItem[];
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  database: 'ok' | 'error';
  time: string;
}

export interface VersionResponse {
  version: string;
  build: string;
  /** When the deployed build was made (ISO, UTC), or null if unknown. */
  builtAt: string | null;
  engineVersion: string;
  apiVersion: 'v1';
}

/** GET /api/v1/activity/:square: stations recently heard transmitting from a board square (ADR-0015). */
export interface SquareActivity {
  square: string;
  /** False when PSKReporter could not be reached and nothing recent is cached. */
  available: boolean;
  /** When unavailable: a short, non-sensitive reason, e.g. "PSKReporter returned HTTP 403". */
  reason?: string;
  /** True when PSKReporter was unreachable and an older cached result (up to an hour) is shown. */
  stale: boolean;
  fetchedAt: string | null;
  windowMinutes: number;
  source: 'PSKReporter';
  /** Distinct callsigns heard transmitting from the square in the window. */
  stations: number;
  /** The most recently heard few, newest first. */
  recent: { callsign: string; band: string | null; mode: string | null; lastHeard: string }[];
}
