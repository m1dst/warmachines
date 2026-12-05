/**
 * Pure scoring: chronological allowance, shots, hits, destruction, counters (ADR-0005).
 * Input QSOs must already be attributed to the player (station identity checked by the caller
 * using @war-machines/shared). QSOs outside the game window or in a mode the rules do not count
 * are ignored defensively.
 */
import { isBandAllowed, isModeAllowed, type Achievement, type GameRules } from '@war-machines/shared';
import type { FleetMachine } from './fleet.js';
import { cellIndex, locatorToCell } from './region.js';
import { parseLocator } from '@war-machines/shared';

export interface EngineQso {
  fingerprint: string;
  workedCallsign: string;
  /** Unix seconds, UTC. */
  qsoAt: number;
  band: string;
  /** Locator as logged (validated on replay); null when missing. */
  locator: string | null;
  /** Normalised mode; absent means FT8 (inputs from before modes were configurable). */
  mode?: string;
  /**
   * When the server first received the contact (Unix seconds), for upload deadlines
   * (rules.uploadWithinHours, ADR-0022). Null or absent: the deadline does not apply (contacts
   * loaded by an organiser, and inputs from before the rule existed).
   */
  receivedAt?: number | null;
}

export interface GameWindow {
  start: number;
  end: number;
}

/** `taken` (shared-hits months): the machine square was already hit by another player; allowance used, no points. */
export type OutcomeKind = 'shot_hit' | 'shot_miss' | 'duplicate_square' | 'missing_locator' | 'invalid_locator' | 'out_of_board' | 'taken';

export interface QsoOutcome {
  /** 1-based position in the consumed sequence. */
  index: number;
  fingerprint: string;
  workedCallsign: string;
  qsoAt: number;
  band: string;
  locator: string | null;
  kind: OutcomeKind;
  cell?: number;
  points: number;
  destroyedOrdinal?: number;
}

export interface Shot {
  cell: number;
  qsoIndex: number;
  qsoAt: number;
  workedCallsign: string;
  hit: boolean;
  machineOrdinal: number | null;
  /**
   * Hits this player landed on the square (0 for a miss). Above 1 only in armoured individual
   * months, where later contacts with other stations in a damaged square hit it again.
   */
  hits: number;
}

export interface PlayerResult {
  eligibleQsos: number;
  consumedQsos: number;
  remainingAllowance: number;
  onBoardContacts: number;
  uniqueShots: number;
  duplicateSquareContacts: number;
  missingLocator: number;
  outOfBoard: number;
  /** Contacts with machine squares another player had already hit (shared-hits months; else 0). */
  takenSquares: number;
  /** Contacts uploaded after the month's deadline (rules.uploadWithinHours): ignored, no allowance used. */
  lateUploads: number;
  hits: number;
  machinesDestroyed: number;
  score: number;
  qsosToFinalScore: number | null;
  lastScoringAt: number | null;
  achievements: Achievement[];
  shots: Shot[];
  destroyed: { ordinal: number; qsoIndex: number; at: number }[];
  outcomes: QsoOutcome[];
}

/** Stable total order: (qsoAt, workedCallsign, band, fingerprint). Returns a new array. */
export function sortEligibleQsos<T extends EngineQso>(qsos: readonly T[]): T[] {
  return [...qsos].sort((a, b) => a.qsoAt - b.qsoAt || cmp(a.workedCallsign, b.workedCallsign) || cmp(a.band, b.band) || cmp(a.fingerprint, b.fingerprint));
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** One player's hit on a machine square in a month-wide (shared or team) month. */
export interface Claim {
  playerId: number;
  fingerprint: string;
  qsoAt: number;
  cell: number;
  ordinal: number;
}

/**
 * The month-wide hits of a shared (ADR-0016) or team (ADR-0021) month: who hit each machine square,
 * and which hit completed each machine.
 */
export interface SharedHits {
  /** The first hit on each machine square (shared months: its only hit, the square's holder). */
  claims: Map<number, Claim>;
  /** Every hit on each machine square in claim order: at most `armour`, each from a different player. */
  hitsByCell: Map<number, Claim[]>;
  /** The hit that destroyed each destroyed machine (its square's last hit, latest across the machine). */
  completedBy: Map<number, Claim>;
}

/** Hits needed to knock out one machine square (rule `armour`; absent means 1). */
export function armourOf(rules: GameRules): number {
  return rules.armour ?? 1;
}

/** Shared and team months are computed for the whole month at once; individual months per player. */
export function isMonthWide(rules: GameRules): boolean {
  return rules.hitMode === 'shared' || rules.hitMode === 'team';
}

/** Total order for claims: earlier QSO time first, then fingerprint, then player id. */
export function claimBefore(a: Claim, b: Claim): boolean {
  return (a.qsoAt - b.qsoAt || cmp(a.fingerprint, b.fingerprint) || a.playerId - b.playerId) < 0;
}

/** The player's eligible contacts in order, and the earliest `qsoAllowance` of them (the consumed ones). */
export function selectConsumed(input: { qsos: readonly EngineQso[]; rules: GameRules; window: GameWindow }): {
  ordered: EngineQso[];
  consumed: EngineQso[];
  ignoredNoLocator: number;
  ignoredLate: number;
} {
  const { rules, window } = input;
  const seen = new Set<string>();
  const inWindow: EngineQso[] = [];
  // With `locatorRequired`, contacts without a valid locator are ignored before the allowance cap.
  let ignoredNoLocator = 0;
  // Upload deadline (ADR-0022): contacts received too long after they were made are ignored, also
  // before the allowance cap, so a late upload never pushes on-time contacts out.
  const deadline = rules.uploadWithinHours === undefined ? null : rules.uploadWithinHours * 3600;
  let ignoredLate = 0;
  for (const q of input.qsos) {
    if (q.qsoAt < window.start || q.qsoAt >= window.end) continue;
    if (!isModeAllowed(rules, q.mode ?? 'FT8')) continue;
    if (!isBandAllowed(rules, q.band)) continue;
    if (seen.has(q.fingerprint)) continue;
    seen.add(q.fingerprint);
    if (deadline !== null && q.receivedAt != null && q.receivedAt - q.qsoAt > deadline) {
      ignoredLate++;
      continue;
    }
    if (rules.locatorRequired && (q.locator === null || parseLocator(q.locator) === null)) {
      ignoredNoLocator++;
      continue;
    }
    inWindow.push(q);
  }
  const ordered = sortEligibleQsos(inWindow);
  return { ordered, consumed: ordered.slice(0, rules.qsoAllowance), ignoredNoLocator, ignoredLate };
}

function cellOf(q: EngineQso, rules: GameRules): number | null {
  if (q.locator === null || !parseLocator(q.locator)) return null;
  const pos = locatorToCell(q.locator, rules.region);
  return pos ? cellIndex(pos, rules.region) : null;
}

/**
 * One player's result.
 * - Individual months: every machine square needs `armour` hits (1 unless the rule is set); after
 *   the first, each hit must come from a contact with a station not yet used on that square.
 * - Shared months (`shared` given, ADR-0016): a machine square scores only for the player holding
 *   its claim, and the destroy bonus only for the claim that completed the machine.
 * - Team months (`shared` given, ADR-0021): a machine square scores for each of the players whose
 *   hit it took (up to `armour`), and every player who hit a destroyed machine gets its bonus, on
 *   their own last hit on it.
 */
export function computePlayerResult(
  input: { qsos: readonly EngineQso[]; rules: GameRules; fleet: readonly FleetMachine[]; window: GameWindow },
  shared?: { playerId: number; hits: SharedHits },
): PlayerResult {
  const { rules, fleet } = input;
  const { ordered, consumed, ignoredNoLocator, ignoredLate } = selectConsumed(input);
  const team = shared !== undefined && rules.hitMode === 'team';
  const armour = armourOf(rules);

  const machineAt = new Map<number, number>();
  for (const m of fleet) for (const c of m.cells) machineAt.set(c, m.ordinal);
  const remainingCells = new Map<number, number>(fleet.map((m) => [m.ordinal, m.cells.length]));
  // Team months: this player's own hits in the month-wide result, and which of them earns each
  // destroyed machine's bonus (their latest hit on that machine).
  const myHits = new Set<string>();
  const bonusFor = new Map<string, number>();
  if (team) {
    const latest = new Map<number, Claim>();
    for (const list of shared.hits.hitsByCell.values())
      for (const c of list) {
        if (c.playerId !== shared.playerId) continue;
        myHits.add(c.fingerprint);
        const held = latest.get(c.ordinal);
        if (!held || claimBefore(held, c)) latest.set(c.ordinal, c);
      }
    for (const [ordinal, c] of latest) if (shared.hits.completedBy.has(ordinal)) bonusFor.set(c.fingerprint, ordinal);
  }

  const shotCells = new Set<number>();
  const shotAt = new Map<number, Shot>();
  /** Individual armoured months: stations already used to hit each square. */
  const stationsOn = new Map<number, Set<string>>();
  const shots: Shot[] = [];
  const destroyed: PlayerResult['destroyed'] = [];
  const outcomes: QsoOutcome[] = [];
  let score = 0;
  let hits = 0;
  let onBoard = 0;
  let duplicates = 0;
  let missing = 0;
  let outOfBoard = 0;
  let taken = 0;
  let qsosToFinalScore: number | null = null;
  let lastScoringAt: number | null = null;

  consumed.forEach((q, i) => {
    const index = i + 1;
    const base = { index, fingerprint: q.fingerprint, workedCallsign: q.workedCallsign, qsoAt: q.qsoAt, band: q.band, locator: q.locator };
    if (q.locator === null || q.locator.trim() === '') {
      missing++;
      outcomes.push({ ...base, kind: 'missing_locator', points: 0 });
      return;
    }
    if (!parseLocator(q.locator)) {
      missing++;
      outcomes.push({ ...base, kind: 'invalid_locator', points: 0 });
      return;
    }
    const cellPos = locatorToCell(q.locator, rules.region);
    if (!cellPos) {
      outOfBoard++;
      outcomes.push({ ...base, kind: 'out_of_board', points: 0 });
      return;
    }
    onBoard++;
    const cell = cellIndex(cellPos, rules.region);
    const ordinal = machineAt.get(cell);
    const previous = shotAt.get(cell);
    // Individual armoured months: a damaged square can be hit again by a contact with another station.
    const rehit = !shared && previous !== undefined && previous.hit && previous.hits < armour && !stationsOn.get(cell)!.has(q.workedCallsign);
    if (previous && !rehit) {
      duplicates++;
      outcomes.push({ ...base, kind: 'duplicate_square', cell, points: 0 });
      return;
    }
    if (shared && ordinal !== undefined) {
      const mine = team ? myHits.has(q.fingerprint) : isClaimOf(shared.hits.claims.get(cell), shared.playerId, q.fingerprint);
      if (!mine) {
        taken++;
        outcomes.push({ ...base, kind: 'taken', cell, points: 0 });
        return;
      }
    }
    shotCells.add(cell);
    if (ordinal === undefined) {
      const shot: Shot = { cell, qsoIndex: index, qsoAt: q.qsoAt, workedCallsign: q.workedCallsign, hit: false, machineOrdinal: null, hits: 0 };
      shots.push(shot);
      shotAt.set(cell, shot);
      outcomes.push({ ...base, kind: 'shot_miss', cell, points: 0 });
      return;
    }
    hits++;
    let points = rules.scoring.hitPoints;
    let destroyedOrdinal: number | undefined;
    let completes: boolean;
    if (shared) {
      completes = team ? bonusFor.get(q.fingerprint) === ordinal : isClaimOf(shared.hits.completedBy.get(ordinal), shared.playerId, q.fingerprint);
    } else {
      // The square is knocked out once it has taken `armour` hits; the machine when all its squares are.
      const squareHits = (previous?.hits ?? 0) + 1;
      const left = squareHits === armour ? remainingCells.get(ordinal)! - 1 : remainingCells.get(ordinal)!;
      remainingCells.set(ordinal, left);
      completes = squareHits === armour && left === 0;
    }
    if (completes) {
      points += rules.scoring.destroyBonus;
      destroyed.push({ ordinal, qsoIndex: index, at: q.qsoAt });
      destroyedOrdinal = ordinal;
    }
    score += points;
    if (points > 0) {
      qsosToFinalScore = index;
      lastScoringAt = q.qsoAt;
    }
    if (previous) {
      previous.hits++;
      stationsOn.get(cell)!.add(q.workedCallsign);
    } else {
      const shot: Shot = { cell, qsoIndex: index, qsoAt: q.qsoAt, workedCallsign: q.workedCallsign, hit: true, machineOrdinal: ordinal, hits: 1 };
      shots.push(shot);
      shotAt.set(cell, shot);
      stationsOn.set(cell, new Set([q.workedCallsign]));
    }
    outcomes.push({ ...base, kind: 'shot_hit', cell, points, ...(destroyedOrdinal !== undefined ? { destroyedOrdinal } : {}) });
  });

  const achievements: Achievement[] = [];
  if (destroyed.length >= 1) achievements.push('first_destroyed');
  if (destroyed.length >= 3) achievements.push('three_destroyed');
  if (fleet.length > 0 && destroyed.length === fleet.length) achievements.push('fleet_destroyed');

  return {
    eligibleQsos: ordered.length,
    consumedQsos: consumed.length,
    remainingAllowance: Math.max(0, rules.qsoAllowance - consumed.length),
    onBoardContacts: onBoard,
    uniqueShots: shotCells.size,
    duplicateSquareContacts: duplicates,
    missingLocator: missing + ignoredNoLocator,
    outOfBoard,
    takenSquares: taken,
    lateUploads: ignoredLate,
    hits,
    machinesDestroyed: destroyed.length,
    score,
    qsosToFinalScore,
    lastScoringAt,
    achievements,
    shots,
    destroyed,
    outcomes,
  };
}

/** One player's contacts for a month (whole-month computation). */
export interface GamePlayerInput {
  playerId: number;
  qsos: readonly EngineQso[];
}

function isClaimOf(c: Claim | undefined, playerId: number, fingerprint: string): boolean {
  return c !== undefined && c.playerId === playerId && c.fingerprint === fingerprint;
}

/**
 * The month-wide hits of a shared or team month. Each player's earliest consumed contact with a
 * machine square is their candidate hit on it; each square takes the earliest candidates (claimBefore)
 * up to its armour (shared months: 1), so every hit comes from a different player. A machine is
 * destroyed when all its squares are full; the latest of those hits completed it.
 */
export function computeSharedHits(input: {
  players: readonly GamePlayerInput[];
  rules: GameRules;
  fleet: readonly FleetMachine[];
  window: GameWindow;
}): SharedHits {
  const { players, rules, fleet, window } = input;
  const needed = rules.hitMode === 'team' ? armourOf(rules) : 1;
  const machineAt = new Map<number, number>();
  for (const m of fleet) for (const c of m.cells) machineAt.set(c, m.ordinal);
  const candidates = new Map<number, Claim[]>();
  for (const p of players) {
    const firstOnCell = new Map<number, Claim>();
    for (const q of selectConsumed({ qsos: p.qsos, rules, window }).consumed) {
      const cell = cellOf(q, rules);
      if (cell === null) continue;
      const ordinal = machineAt.get(cell);
      if (ordinal === undefined) continue;
      const candidate: Claim = { playerId: p.playerId, fingerprint: q.fingerprint, qsoAt: q.qsoAt, cell, ordinal };
      const held = firstOnCell.get(cell);
      if (!held || claimBefore(candidate, held)) firstOnCell.set(cell, candidate);
    }
    for (const [cell, c] of firstOnCell) candidates.set(cell, [...(candidates.get(cell) ?? []), c]);
  }
  const claims = new Map<number, Claim>();
  const hitsByCell = new Map<number, Claim[]>();
  for (const [cell, list] of candidates) {
    const taken = list.sort((a, b) => (claimBefore(a, b) ? -1 : 1)).slice(0, needed);
    hitsByCell.set(cell, taken);
    claims.set(cell, taken[0]!);
  }
  const completedBy = new Map<number, Claim>();
  for (const m of fleet) {
    const lists = m.cells.map((c) => hitsByCell.get(c) ?? []);
    if (lists.some((l) => l.length < needed)) continue;
    completedBy.set(
      m.ordinal,
      lists.map((l) => l[l.length - 1]!).reduce((a, b) => (claimBefore(a, b) ? b : a)),
    );
  }
  return { claims, hitsByCell, completedBy };
}

/**
 * Results for every player of a month. Individual months score each player on their own; shared
 * (ADR-0016) and team (ADR-0021) months score everyone against the month-wide hits
 * (computeSharedHits). Callers pass only players whose contacts may claim squares (active accounts).
 */
export function computeGameResults(input: { players: readonly GamePlayerInput[]; rules: GameRules; fleet: readonly FleetMachine[]; window: GameWindow }): {
  results: Map<number, PlayerResult>;
  shared: SharedHits | null;
} {
  const { players, rules, fleet, window } = input;
  const results = new Map<number, PlayerResult>();
  if (!isMonthWide(rules)) {
    for (const p of players) results.set(p.playerId, computePlayerResult({ qsos: p.qsos, rules, fleet, window }));
    return { results, shared: null };
  }
  const shared = computeSharedHits(input);
  for (const p of players) results.set(p.playerId, computePlayerResult({ qsos: p.qsos, rules, fleet, window }, { playerId: p.playerId, hits: shared }));
  return { results, shared };
}
