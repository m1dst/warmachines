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
   * When the month counts a mode group (spec 019), this is the expanded list: the groups' members as
   * they were when the rules were written, plus any named modes, sorted.
   */
  modes?: 'all' | string[];
  /**
   * What the organiser chose when the month counts a mode group (spec 019): the group tokens `phone`
   * and `digital` and named modes. For wording only: whether a contact counts is decided by `modes`,
   * which holds the groups' members as they were when the rules were written. Absent: no group.
   */
  modeChoice?: string[];
  /** Bands that count: "all" or a list such as ["20m"]. Absent means all bands. */
  bands?: 'all' | string[];
  /**
   * true: contacts without a valid locator are ignored (no shot, no allowance used). Absent or
   * false (snapshots created before 2026-11-27): they use allowance but never fire a shot.
   */
  locatorRequired?: boolean;
  /**
   * 'shared' ("first come, first served", ADR-0016): the first contact by QSO time to hit a machine
   * square claims it for everyone. 'team' (ADR-0021): one board for everyone; each machine square
   * takes `armour` hits from different players, all of whom score, and everyone who hit a machine
   * gets its destroy bonus. Absent or 'individual': every player hunts the fleet separately.
   */
  hitMode?: 'individual' | 'shared' | 'team';
  /**
   * Hits each machine square needs before it is knocked out (ADR-0021), 1–5; absent means 1.
   * Individual months: after the first hit, each must be a contact with a station not yet used on
   * that square. Team months: each from a different player. Not allowed with 'shared'.
   */
  armour?: number;
  /**
   * Keep the fleet's make-up secret until the month is finalised (ADR-0021): public rules carry an
   * empty `fleet`, and players see only machines that have been destroyed. Absent means false.
   */
  hideFleet?: boolean;
  /**
   * Upload deadline in hours (ADR-0022), 1–720; absent means none. A contact counts only if the
   * server first received it within this many hours of the QSO time. Late contacts are ignored (no
   * shot, no allowance). Contacts an organiser loads for a member (`game load`) are exempt.
   */
  uploadWithinHours?: number;
  /**
   * Fog (spec 017, ADR-0027): until the month is finalised, the map and the mask are not sent.
   * 'thick' also withholds every result (hits, scores, ranks). Absent means no fog.
   */
  fog?: FogMode;
  fleet: MachineSpec[];
  scoring: { hitPoints: number; destroyBonus: number };
  placement: { noTouch: boolean };
  submissionGraceDays: number;
  revealFleetOnCompletion: boolean;
  region: RegionDefinition;
  mask: EligibilityMask;
}

/** The two strengths of fog (spec 017). */
export type FogMode = 'fog' | 'thick';

/** A player's fog handicap (spec 018): 017's strengths, applied to one player. */
export type FogHandicap = FogMode;

/** The rules as sent to players and visitors. */
export type PublicGameRules = Omit<GameRules, 'mask'> & {
  /** Null while fog is in force (spec 017). */
  mask: EligibilityMask | null;
};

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
  /** 1 for a month's first game; 2 to 9 for games that replaced another part-way through it (spec 015). */
  sequence: number;
  /** The game this one replaced, or null. */
  replacesGameId: string | null;
  /** The game that replaced this one, or null. */
  replacedByGameId: string | null;
  /** Ended before its calendar month did (it was replaced, or finalised early). */
  endedEarly: boolean;
}

export interface GameDetail extends GameSummary {
  rules: PublicGameRules;
  /**
   * SHA-256 of the full rules snapshot. Null while a hidden fleet is secret (ADR-0021) or fog is in
   * force (spec 017): the hash covers the fleet's make-up and the mask, which could otherwise be
   * guessed and checked against it. The fleet commitment, salted with the secret seed, still binds
   * the fleet in the meantime.
   */
  rulesHash: string | null;
  /** The fog in force now, or null (none, or cleared). */
  fog: FogMode | null;
  engineVersion: string;
  /** SHA-256 commitment to the secret fleet published at creation. */
  fleetCommitment: string;
  /** When the fleet commitment was published (the game's creation time). */
  committedAt: string;
  /** Organiser changes to this game's counting rules after it was created, oldest first (ADR-0014). */
  rulesChanges: RulesChange[];
}

/** One audited change to a running game's counting rules (`game set-modes` / `game require-locator`). */
export interface RulesChange {
  at: string;
  rule: 'modes' | 'locatorRequired';
  /**
   * Previous value; null means the field was absent (FT8 only / locator not required). For modes,
   * `from` and `to` are the organiser's choice, which may contain `phone` and `digital` (spec 019).
   */
  from: 'all' | string[] | boolean | null;
  to: 'all' | string[] | boolean;
  /**
   * A modes change involving a mode group (spec 019): the exact modes counted before and after, so a
   * page can tell whether the change widened or narrowed what counts. Absent for other changes.
   */
  fromModes?: 'all' | string[] | null;
  toModes?: 'all' | string[];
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

/** Values marked "null in thick fog" are withheld while thick fog is in force (spec 017). */
export interface LeaderboardEntry {
  /** Null in thick fog. */
  rank: number | null;
  callsign: string;
  /** Null in thick fog. */
  score: number | null;
  /** Null in thick fog. */
  uniqueShots: number | null;
  /** Null in thick fog. */
  hits: number | null;
  /** Null in thick fog. */
  machinesDestroyed: number | null;
  consumedQsos: number;
  /** Contacts that landed on the board: shots fired (spec 017). */
  shotsFired: number;
  /** Null in thick fog. */
  qsosToFinalScore: number | null;
  lastScoringAt: string | null;
  achievements: Achievement[];
  /**
   * The player's fog handicap, shown as a badge (spec 018, FR-1809). Live months: current; finalised
   * months: at finalisation. A live thick handicap withholds every result on the entry.
   */
  handicap: FogHandicap | null;
}

export interface LeaderboardResponse {
  game: GameSummary;
  provisional: boolean;
  entries: LeaderboardEntry[];
  /** Thick fog in force: entries carry no results (spec 017). */
  fogged: boolean;
  generatedAt: string;
  /** Each ranked player's board can be opened (`GET /games/:id/players/:callsign`): the month is final and its fleet revealed. */
  boardsAvailable: boolean;
}

/**
 * Another player's board for a finished month (final and fleet revealed). Shows which squares they
 * hit or missed, never their contacts: cells carry no worked callsign or contact time.
 */
export interface PublicPlayerBoard {
  callsign: string;
  rank: number;
  game: GameDetail;
  counters: Pick<PlayerCounters, 'consumedQsos' | 'uniqueShots' | 'hits' | 'machinesDestroyed' | 'score'>;
  cells: BoardCell[];
  fleetStatus: PlayerGameState['fleetStatus'];
  achievements: Achievement[];
  /** The player's fog handicap when the month was finalised (spec 018). */
  handicap: FogHandicap | null;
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
  /** Cloudflare Web Analytics site token (setting `analytics.cloudflareToken`, ADR-0030); null means no analytics. Public by design. */
  analyticsToken: string | null;
  /** Months a finished game's contacts are kept (setting `retention.qsoMonths`), for the privacy page. */
  qsoRetentionMonths: number;
  /** Who to ask about privacy, in the club's words (setting `privacy.contact`), or null. Public. */
  privacyContact: string | null;
  /** The club's legal basis for using the data, in its own words (setting `privacy.legalBasis`), or null. */
  privacyLegalBasis: string | null;
  /** The game whose window holds the present (spec 015: may be a replacement such as 2026-12b). */
  currentGameId: string;
  /** The game before the current one (the game it replaced, or the previous month's last game), or null. */
  previousGameId: string | null;
  /** Games currently accepting imports (the current game, and the previous one during its grace). */
  openGames: { id: string; startsAt: string; endsAt: string; submissionClosesAt: string; qsoAllowance: number }[];
  apiVersion: 'v1';
  limits: { maxRecordsPerBatch: number; maxBatches: number; maxRequestBytes: number };
}

// ---------------------------------------------------------------------------
// Player state
// ---------------------------------------------------------------------------

/** 'fired': thick fog only (spec 017), a square the player fired at, result hidden. */
export type CellState = 'unplayed' | 'miss' | 'hit' | 'destroyed' | 'fired';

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
  /** Team months: callsigns of everyone who hit this machine square, in order. */
  hitBy?: string[];
  /** Armoured months (rule `armour` above 1): hits the square has taken and hits it needs. */
  damage?: { hits: number; needed: number };
}

export interface PlayerCounters {
  eligibleQsos: number;
  consumedQsos: number;
  remainingAllowance: number;
  onBoardContacts: number;
  /** Null in thick fog (spec 017): a hit changes how it counts in shared and team months. */
  uniqueShots: number | null;
  /** Null in thick fog: a hit changes how it counts in armoured months. */
  duplicateSquareContacts: number | null;
  missingLocator: number;
  outOfBoard: number;
  /** Contacts with squares another player had already hit (shared-hits months; else 0). Null in thick fog. */
  takenSquares: number | null;
  /** Contacts uploaded after the month's deadline (rules.uploadWithinHours; else 0). */
  lateUploads: number;
  /** Null in thick fog. */
  hits: number | null;
  /** Null in thick fog. */
  machinesDestroyed: number | null;
  /** Null in thick fog. */
  score: number | null;
}

export interface DestroyedMachine {
  ordinal: number;
  type: string;
  name: string;
  length: number;
  cells: number[];
  destroyedAt: string;
  /** Shared and team months only: callsign of the player credited with the destroying hit. */
  destroyedBy?: string;
}

/**
 * The player's best contact of the month (spec 014): the contact that destroyed their first
 * machine, otherwise their first hit. Only ever sent to the player it belongs to.
 */
export interface BestContact {
  workedCallsign: string;
  square: string;
  at: string;
  /** Present when this contact destroyed a machine. */
  machineName?: string;
}

/**
 * GET /games/:id/summary: the month in numbers for a finalised month (spec 014, ADR-0023). Built
 * when the month is finalised. With the fleet unrevealed it names no square; it never names a
 * worked station. Months finalised before this existed carry only `players` and `averageScore`.
 */
export interface MonthSummary {
  gameId: string;
  /** Players in the final standings. */
  players: number;
  /** Mean points over `players`, one decimal place (the club average). */
  averageScore: number;
  /** Eligible squares no player shot; null when unknown (months finalised before spec 014). */
  squaresNeverPlayed: number | null;
  /** Null when the fleet is not revealed or nobody shot. */
  mostShot: { square: string; players: number } | null;
  /** `callsign` is the player, never the station worked; `square` only when the fleet is revealed. */
  firstHit: { callsign: string; at: string; square?: string } | null;
  /** Revealed fleets only: the machine destroyed last by anyone, or the first never found. */
  longestSurvivor: { type: string; name: string; squares: string[]; destroyedAt?: string; neverFound: boolean } | null;
  /** Shared and team months only: when the last machine fell and every callsign credited with a hit. */
  fleetDestroyed: { at: string; by: string[] } | null;
}

// ---------------------------------------------------------------------------
// Certificates (spec 016)
// ---------------------------------------------------------------------------

/** Podium medal for final ranks 1 to 3 (ties share it). Display only: scoring is unchanged. */
export type Medal = 'gold' | 'silver' | 'bronze';

/**
 * GET /games/:id/certificates/:callsign: one player's certificate for a finalised battle. Same
 * visibility as the leaderboard. Holds no worked station, and for a battle whose fleet was not
 * revealed no board and no square (Principle V).
 */
export interface CertificateResponse {
  /** e.g. "WM-2612B-K7Q4XM2D": stable for this player and battle, unique within the installation. */
  number: string;
  /** Site-relative path of the certificate page, e.g. "/certificates/2026-12b/G4ABC". */
  path: string;
  /** The battle, as on its history page. */
  game: GameDetail;
  /** Callsign as recorded in the final standings. */
  callsign: string;
  rank: number;
  /** Ranked operators in the battle. */
  operators: number;
  /** Another player shares this rank ("Joint 2nd"). */
  tied: boolean;
  score: number;
  hits: number;
  uniqueShots: number;
  machinesDestroyed: number;
  /** Machines in the fleet. */
  fleetSize: number;
  qsosToFinalScore: number | null;
  consumedQsos: number;
  achievements: Achievement[];
  /** Ranks 1 to 3 only. */
  medal: Medal | null;
  /** Every player ranked 1. */
  victory: boolean;
  /** Shared and team months whose fleet was destroyed, for a player credited with a hit. */
  fleetDestroyedTogether: { at: string } | null;
  /** Club average points (month in numbers); null when not known. */
  clubAverage: number | null;
  /** Null when no record exists and the battle's contacts are no longer kept. */
  details: CertificateDetails | null;
  /** The fog handicap the player had when the battle was finalised (spec 018): the certificate says so. */
  handicap: FogHandicap | null;
}

export interface CertificateDetails {
  /** Machines the player destroyed (or was credited with), oldest first. */
  destroyed: { type: string; name: string; at: string }[];
  /** The contact that destroyed their first machine, else their first hit; null with no hits. `square` only when the fleet was revealed. Never the station worked. */
  bestShot: { at: string; machineName?: string; square?: string } | null;
  /** Only when the fleet was revealed: hit squares of an unrevealed fleet would show where machines were. */
  board: CertificateBoard | null;
}

export interface CertificateBoard {
  cols: number;
  rows: number;
  /** One character per cell, row by row: '.' unplayed, 'o' miss, 'x' hit, '#' destroyed, '-' blocked (cannot hold a machine). */
  cells: string;
  /** Machines the player did not destroy, as outlines (cell indices). */
  unfound: { name: string; cells: number[] }[];
  /** Locator squares of the first and last cell, for the caption. */
  firstSquare: string;
  lastSquare: string;
}

/** GET /me/certificates: the signed-in player's certificates, newest battle first. */
export interface MyCertificatesResponse {
  certificates: {
    gameId: string;
    name: string;
    startsAt: string;
    endsAt: string;
    rank: number;
    operators: number;
    score: number;
    medal: Medal | null;
    /** Same as CertificateResponse.path. */
    path: string;
  }[];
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
  /** The player's own best contact (spec 014); null with no hits. Never on public boards. */
  bestContact: BestContact | null;
  /** When the player last completed an upload (any month); null with none. */
  lastUploadAt: string | null;
  /** When every machine on the player's board (the shared board in shared and team months) was destroyed. */
  fleetDestroyedAt: string | null;
  /**
   * The player's fog handicap for this month (spec 018): their current one while the month is open,
   * the one in force at finalisation afterwards. Null: none. `game` already reflects it (effective fog).
   */
  handicap: FogHandicap | null;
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
  /** The signed-in player's current fog handicap, so pages drawn from public data can fog the board (spec 018). */
  fogHandicap?: FogHandicap | null;
  /** When the current handicap was set (ISO UTC), or null without one. The web shows its banner again after a change. */
  fogHandicapSince?: string | null;
  /** Present only for active organisers (spec 020). */
  organiser?: true;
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

// The import protocol is radio-kit's (ADR-0020; spec 011-adopt-radio-kit, contracts/import-api.md):
// a replace names the months it replaces as `scopes`; refusals carry a `code`; a batch's response
// carries no per-game results (the page reads them from GET /me/games/:id).
export type { ImportBatchResponse, ImportStatus } from '@sdarc/radio-kit/imports/types';

export type ImportMode = 'merge' | 'replace';

export interface ImportBatchRequest {
  importToken: string;
  batchIndex: number;
  batchCount: number;
  mode: ImportMode;
  /** Required in replace mode: the months (game ids, `YYYY-MM`) whose QSOs this import fully replaces. */
  scopes?: string[];
  /** Optional source description, e.g. file name (truncated, for the import history). */
  source?: string;
  records: QsoInput[];
}

export interface ImportRejection {
  index: number;
  code: QsoRejectReason;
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

// ---------------------------------------------------------------------------
// Organiser area (spec 020; contracts/api.md). Only active organisers ever receive these.
// ---------------------------------------------------------------------------

export type AccountStatus = 'active' | 'suspended' | 'deleted';

export interface OrganiserAccountSummary {
  id: number;
  /** Null for a deleted account. */
  callsign: string | null;
  status: AccountStatus;
  createdAt: string;
  /** From sessions still stored, so null when the player has not been seen recently. */
  lastSeenAt: string | null;
  /** Contacts that counted, over every month with a result. */
  contactsCounted: number;
  organiser: boolean;
  /** Active and never had a credential: the next person to register the callsign gets the account (ADR-0032). */
  noKey: boolean;
  deletionRequestedAt: string | null;
  handicap: FogHandicap | null;
}

/** GET /api/v1/organiser/accounts */
export interface OrganiserAccountList {
  page: number;
  pageSize: number;
  total: number;
  accounts: OrganiserAccountSummary[];
}

/** One organiser action, from the audit log. Nothing else of an audit entry is ever sent. */
export interface OrganiserAction {
  at: string;
  /** A callsign, "Command line" or "Deleted player". */
  by: string;
  /** The audit action, e.g. "player.suspended"; "other" for one the site does not know. */
  action: string;
  account: { id: number; callsign: string | null } | null;
  gameId: string | null;
  /** Null when none was given, or when it is withheld because the account has been deleted. */
  reason: string | null;
}

/** GET /api/v1/organiser/accounts/:id */
export interface OrganiserAccount extends OrganiserAccountSummary {
  isSelf: boolean;
  aliases: string[];
  accessKeySince: string | null;
  recoveryCodeExpiresAt: string | null;
  signedInDevices: number;
  handicapSetAt: string | null;
  stored: { contacts: number; uploads: number; finalStandings: number; unfinishedResults: number };
  uploads: { at: string; received: number; accepted: number; duplicate: number; rejected: number }[];
  /** Finalised months only. */
  results: { gameId: string; rank: number | null; operators: number; score: number }[];
  history: OrganiserAction[];
  /** For display; the server checks every action again. */
  allowed: {
    suspend: boolean;
    restore: boolean;
    signOut: boolean;
    handicap: boolean;
    recoveryCode: boolean;
    delete: boolean;
    makeOrganiser: boolean;
    removeOrganiser: boolean;
  };
  /** Removing the thick fog handicap now would show results that are hidden in an open month. */
  handicapRemovalReveals: boolean;
}

export interface AttentionGroup {
  /** The full number; at most 50 accounts are listed. */
  count: number;
  accounts: { id: number; callsign: string; at: string; organiser?: boolean }[];
}

/** GET /api/v1/organiser/dashboard */
export interface OrganiserDashboard {
  attention: { deletionRequests: AttentionGroup; noKey: AttentionGroup; claims: AttentionGroup };
  currentGame: { game: GameDetail; players: number; contacts: number } | null;
  actions: OrganiserAction[];
}

/** GET /api/v1/organiser/organisers */
export interface OrganiserList {
  organisers: { id: number; callsign: string; status: AccountStatus; grantedAt: string; grantedBy: string; isSelf: boolean }[];
  canStepDown: boolean;
}

/** The account as it is after a change. */
export interface OrganiserChangeResponse {
  account: OrganiserAccount;
}

/** POST /api/v1/organiser/accounts/:id/recovery-code. The code is never sent again. */
export interface RecoveryCodeResponse extends OrganiserChangeResponse {
  recoveryCode: string;
  expiresAt: string;
}
