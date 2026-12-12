/**
 * End-of-game moments (spec 014) in a real browser, from fixture API responses. The e2e database is
 * shared by every spec file in a run and the current month is created on the first request, so
 * finalising it or switching it to a team month here would break the specs that run after this one.
 * The Worker tests cover the server; these fixtures are built with the real engine, so the browser's
 * fleet check passes against them just as it does against a real month.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { Page, Route } from '@playwright/test';
import type {
  BoardCell,
  GameDetail,
  GameRules,
  LeaderboardEntry,
  LeaderboardResponse,
  MonthSummary,
  PlayerGameState,
  PublicPlayerBoard,
} from '@war-machines/shared';

export const FINAL = '2026-11';
export const NEXT = '2026-12';
export const ME = 'G4ME';
const SEED = 'e2e-end-of-game-seed';

export interface FleetMachine {
  ordinal: number;
  type: string;
  name: string;
  length: number;
  cells: number[];
}

interface EngineVariant {
  rules: GameRules;
  fleet: FleetMachine[];
  commitment: string;
  labels: string[];
  squares: string[];
}

/** Engine-derived data from fixtures/engine-data.ts, run with tsx (see its header). */
function engineData(req: Record<string, { seed: string; rules?: Partial<GameRules> }>): Record<string, EngineVariant> {
  const out = execFileSync(
    process.execPath,
    [join('node_modules', 'tsx', 'dist', 'cli.mjs'), join('tests', 'e2e', 'fixtures', 'engine-data.ts'), JSON.stringify(req)],
    {
      encoding: 'utf8',
    },
  );
  return JSON.parse(out) as Record<string, EngineVariant>;
}

export interface Scenario {
  /** The current month's rules and state (the board page). */
  current?: { rules?: Partial<GameRules>; state?: GameDetail['state']; board?: (fleet: FleetMachine[], rules: GameRules) => Partial<PlayerGameState> };
  /** The finalised month's rules. */
  final?: { rules?: Partial<GameRules> };
}

const iso = (s: number) => new Date(s * 1000).toISOString().replace('.000Z', 'Z');

export function detail(id: string, state: GameDetail['state'], rules: GameRules, commitment: string, extra: Partial<GameDetail> = {}): GameDetail {
  const [y, m] = id.split('-').map(Number) as [number, number];
  const start = Date.UTC(y, m - 1, 1) / 1000;
  const end = Date.UTC(y, m, 1) / 1000;
  return {
    id,
    name: new Date(start * 1000).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    startsAt: iso(start),
    endsAt: iso(end),
    submissionClosesAt: iso(end + 3 * 86_400 - 60),
    state,
    finalisedAt: state === 'completed' ? iso(end + 3 * 86_400 + 300) : null,
    fleetRevealed: state === 'completed' && rules.revealFleetOnCompletion,
    playerCount: 4,
    sequence: 1,
    replacesGameId: null,
    replacedByGameId: null,
    endedEarly: false,
    // Fog in force (spec 017): the mask and the rules hash are withheld, as the Worker does.
    rules: rules.fog && state !== 'completed' ? { ...rules, mask: null } : rules,
    rulesHash: state === 'completed' ? 'sha256:fixture' : null,
    engineVersion: rules.engineVersion,
    fleetCommitment: commitment,
    committedAt: iso(start + 5),
    rulesChanges: [],
    fog: state === 'completed' ? null : (rules.fog ?? null),
    ...extra,
  };
}

function cellsFor(v: EngineVariant, marks: Map<number, Partial<BoardCell>>): BoardCell[] {
  const rules = v.rules;
  return Array.from({ length: rules.region.cols * rules.region.rows }, (_, index) => ({
    index,
    label: v.labels[index]!,
    square: v.squares[index]!,
    state: 'unplayed' as const,
    blocked: rules.mask.cells[index] !== '1',
    ...marks.get(index),
  }));
}

function counters(over: Partial<PlayerGameState['counters']> = {}): PlayerGameState['counters'] {
  return {
    eligibleQsos: 60,
    consumedQsos: 60,
    remainingAllowance: 190,
    onBoardContacts: 50,
    uniqueShots: 41,
    duplicateSquareContacts: 9,
    missingLocator: 0,
    outOfBoard: 10,
    takenSquares: 0,
    lateUploads: 0,
    hits: 9,
    machinesDestroyed: 1,
    score: 14,
    ...over,
  };
}

export interface Fixtures {
  fleet: FleetMachine[];
  finalGame: GameDetail;
  /** The current month (NEXT) as served, and my board in it. */
  current: GameDetail;
  myCurrent: PlayerGameState;
  myFinal: PlayerGameState;
  summary: MonthSummary;
  leaderboard: LeaderboardResponse;
}

/** Serves the scenario's API responses; everything else goes to the real server. */
export async function mockEndOfGame(page: Page, scenario: Scenario = {}): Promise<Fixtures> {
  const data = engineData({ final: { seed: SEED, rules: scenario.final?.rules }, current: { seed: `${SEED}-current`, rules: scenario.current?.rules } });
  const fin = data.final!;
  const cur = data.current!;
  const finalRules = fin.rules;
  const fleet = fin.fleet;
  const commitment = fin.commitment;
  const sq = (c: number) => fin.squares[c]!;
  const finalGame = detail(FINAL, 'completed', finalRules, commitment);
  const t0 = Date.parse(finalGame.startsAt) / 1000;

  // My finalised month: the first machine destroyed, one square of the second hit, a few misses.
  const [m0, m1] = fleet;
  const machineCells = new Set(fleet.flatMap((m) => m.cells));
  const misses = Array.from({ length: 100 }, (_, i) => i)
    .filter((i) => !machineCells.has(i) && finalRules.mask.cells[i] === '1')
    .slice(0, 6);
  const marks = new Map<number, Partial<BoardCell>>();
  m0!.cells.forEach((c, i) =>
    marks.set(c, { state: 'destroyed', machineType: m0!.type, machineName: m0!.name, shotAt: iso(t0 + 86_400 * (2 + i)), shotBy: `DL${i}AAA` }),
  );
  marks.set(m1!.cells[0]!, { state: 'hit', shotAt: iso(t0 + 86_400 * 6), shotBy: 'OK1HIT' });
  misses.forEach((c, i) => marks.set(c, { state: 'miss', shotAt: iso(t0 + 3600 * i), shotBy: `F${i}MISS` }));
  const myFinal: PlayerGameState = {
    game: finalGame,
    counters: counters(),
    cells: cellsFor(fin, marks),
    destroyed: [{ ordinal: m0!.ordinal, type: m0!.type, name: m0!.name, length: m0!.length, cells: m0!.cells, destroyedAt: iso(t0 + 86_400 * 3) }],
    fleetStatus: fleet.map((m) => ({ ordinal: m.ordinal, type: m.type, name: m.name, length: m.length, destroyed: m.ordinal === m0!.ordinal })),
    achievements: ['first_destroyed'],
    qsosToFinalScore: 40,
    lastScoringAt: iso(t0 + 86_400 * 6),
    rank: 2,
    recalculatedAt: iso(t0 + 86_400 * 20),
    bestContact: { workedCallsign: 'DL1AAA', square: sq(m0!.cells[m0!.cells.length - 1]!), at: iso(t0 + 86_400 * 3), machineName: m0!.name },
    lastUploadAt: iso(t0 + 86_400 * 20),
    fleetDestroyedAt: null,
    handicap: null,
  };

  const entry = (rank: number, callsign: string, score: number): LeaderboardEntry => ({
    rank,
    callsign,
    score,
    uniqueShots: 30,
    hits: 5,
    machinesDestroyed: 1,
    consumedQsos: 100,
    shotsFired: 95,
    qsosToFinalScore: 90,
    lastScoringAt: iso(t0 + 86_400 * 9),
    achievements: [],
    handicap: null,
  });
  const leaderboard: LeaderboardResponse = {
    game: finalGame,
    provisional: false,
    entries: [entry(1, 'G4WIN', 31), entry(2, ME, 14), entry(2, 'G4TIE', 14), entry(4, 'G4FOUR', 3)],
    generatedAt: iso(t0 + 86_400 * 34),
    fogged: false,
    boardsAvailable: finalGame.fleetRevealed,
  };
  const revealed = finalGame.fleetRevealed;
  const summary: MonthSummary = {
    gameId: FINAL,
    players: 4,
    averageScore: 15.5,
    squaresNeverPlayed: 37,
    mostShot: revealed ? { square: sq(misses[0]!), players: 3 } : null,
    firstHit: { callsign: 'G4WIN', at: iso(t0 + 7200), ...(revealed ? { square: sq(m0!.cells[0]!) } : {}) },
    longestSurvivor: revealed ? { type: fleet[4]!.type, name: fleet[4]!.name, squares: fleet[4]!.cells.map(sq), neverFound: true } : null,
    fleetDestroyed: null,
  };

  // The current month (board page).
  const curRules = cur.rules;
  const curFleet = cur.fleet;
  const current = detail(NEXT, scenario.current?.state ?? 'active', curRules, cur.commitment);
  const myCurrent: PlayerGameState = {
    game: current,
    counters: counters({ consumedQsos: 20, remainingAllowance: 230, score: 0, hits: 0, machinesDestroyed: 0 }),
    cells: cellsFor(cur, new Map()),
    destroyed: [],
    fleetStatus: curRules.hideFleet ? [] : curFleet.map((m) => ({ ordinal: m.ordinal, type: m.type, name: m.name, length: m.length, destroyed: false })),
    achievements: [],
    qsosToFinalScore: null,
    lastScoringAt: null,
    rank: 3,
    recalculatedAt: iso(Date.parse(current.startsAt) / 1000 + 86_400),
    bestContact: null,
    lastUploadAt: iso(Date.parse(current.startsAt) / 1000 + 86_400 * 25),
    fleetDestroyedAt: null,
    handicap: null,
    ...scenario.current?.board?.(curFleet, curRules),
  };

  const publicBoard: PublicPlayerBoard = {
    callsign: 'G4WIN',
    rank: 1,
    game: finalGame,
    counters: { consumedQsos: 100, uniqueShots: 30, hits: 5, machinesDestroyed: 1, score: 31 },
    cells: myFinal.cells.map(({ shotAt: _a, shotBy: _b, ...c }) => c),
    fleetStatus: myFinal.fleetStatus,
    achievements: [],
    handicap: null,
  };

  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    switch (path) {
      case '/config': {
        const real = (await (await route.fetch()).json()) as Record<string, unknown>;
        return json(route, {
          ...real,
          currentGameId: NEXT,
          previousGameId: FINAL,
          openGames: [
            {
              id: NEXT,
              startsAt: current.startsAt,
              endsAt: current.endsAt,
              submissionClosesAt: current.submissionClosesAt,
              qsoAllowance: curRules.qsoAllowance,
            },
          ],
          activityEnabled: false,
          liveActivityEnabled: false,
        });
      }
      case '/auth/me':
        return json(route, {
          authenticated: true,
          principal: { playerId: 2, callsign: ME, aliases: [], status: 'active', sessionExpiresAt: iso(Date.now() / 1000 + 86_400) },
        });
      case '/games/current':
      case `/games/${NEXT}`:
        return json(route, current);
      case `/me/games/${NEXT}`:
        return json(route, myCurrent);
      case `/games/${FINAL}`:
        return json(route, finalGame);
      case `/games/${FINAL}/leaderboard`:
        return json(route, leaderboard);
      case `/games/${FINAL}/summary`:
        return json(route, summary);
      case `/games/${FINAL}/fleet`:
        return revealed
          ? json(route, { gameId: FINAL, seed: SEED, fleetCommitment: commitment, machines: fleet })
          : json(route, { error: { code: 'FORBIDDEN', message: 'The fleet for this game has not been revealed.' } }, 403);
      case `/me/games/${FINAL}`:
        return json(route, myFinal);
      case `/games/${FINAL}/players/G4WIN`:
        return json(route, publicBoard);
      default:
        if (path.startsWith('/games/') || path.startsWith('/me/games/')) return json(route, { error: { code: 'NOT_FOUND', message: 'No such game.' } }, 404);
        return route.continue();
    }
  });
  return { fleet, finalGame, current, myCurrent, myFinal, summary, leaderboard };
}

/** Every animation running on the page (none should, with reduced motion). */
export async function runningAnimations(page: Page): Promise<number> {
  return page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
}
