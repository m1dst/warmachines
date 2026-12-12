/** A certificate for G4ME in November 2026, built from the end-of-game fixtures (spec 016). */
import type { Page, Route } from '@playwright/test';
import type { CertificateResponse } from '@war-machines/shared';
import { FINAL, ME, mockEndOfGame, type Fixtures } from './end-of-game.js';

const SYMBOL: Record<string, string> = { miss: 'o', hit: 'x', destroyed: '#' };

export function certificate(f: Fixtures): CertificateResponse {
  const { cols, rows } = f.finalGame.rules.region;
  const mask = f.finalGame.rules.mask!; // a finalised month: never fogged
  const destroyedCells = new Set(f.myFinal.destroyed.flatMap((d) => d.cells));
  const m0 = f.myFinal.destroyed[0]!;
  return {
    number: 'WM-2611-K7Q4XM2D',
    path: `/certificates/${FINAL}/${ME}`,
    game: f.finalGame,
    callsign: ME,
    rank: 2,
    operators: 4,
    tied: true,
    // A finalised month: never fogged, so every result is present.
    score: f.myFinal.counters.score!,
    hits: f.myFinal.counters.hits!,
    uniqueShots: f.myFinal.counters.uniqueShots!,
    machinesDestroyed: f.myFinal.counters.machinesDestroyed!,
    fleetSize: f.fleet.length,
    qsosToFinalScore: 40,
    consumedQsos: f.myFinal.counters.consumedQsos,
    achievements: ['first_destroyed'],
    medal: 'silver',
    victory: false,
    fleetDestroyedTogether: null,
    clubAverage: f.summary.averageScore,
    handicap: null,
    details: {
      destroyed: [{ type: m0.type, name: m0.name, at: m0.destroyedAt }],
      bestShot: { at: m0.destroyedAt, machineName: m0.name, square: f.myFinal.bestContact!.square },
      board: {
        cols,
        rows,
        cells: f.myFinal.cells.map((c, i) => (mask.cells[i] !== '1' ? '-' : (SYMBOL[c.state] ?? '.'))).join(''),
        unfound: f.fleet.filter((m) => !m.cells.some((c) => destroyedCells.has(c))).map((m) => ({ name: m.name, cells: m.cells })),
        firstSquare: 'JN00',
        lastSquare: 'JO99',
      },
    },
  };
}

export interface CertificateScenario {
  /** Changes G4ME's certificate (an unrevealed fleet, fourth place and so on). */
  change?: (c: CertificateResponse) => CertificateResponse;
  /** Results for club members only, and the visitor is signed out. */
  membersOnly?: boolean;
}

/** Serves the end-of-game fixtures plus G4ME's certificate; other callsigns have none. */
export async function mockCertificates(page: Page, scenario: CertificateScenario = {}): Promise<CertificateResponse> {
  const f = await mockEndOfGame(page);
  const cert = (scenario.change ?? ((c) => c))(certificate(f));
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (scenario.membersOnly && path === '/auth/me') return json(route, { authenticated: false });
    if (scenario.membersOnly && path.startsWith(`/games/${FINAL}/certificates/`))
      return json(route, { error: { code: 'UNAUTHENTICATED', message: 'Sign in to see results.' } }, 401);
    if (path === `/games/${FINAL}/certificates/${ME}`) return json(route, cert);
    if (path === '/me/certificates')
      return json(route, {
        certificates: [
          {
            gameId: FINAL,
            name: cert.game.name,
            startsAt: cert.game.startsAt,
            endsAt: cert.game.endsAt,
            rank: 2,
            operators: 4,
            score: cert.score,
            medal: 'silver',
            path: cert.path,
          },
        ],
      });
    if (path === '/me/imports') return json(route, { imports: [] });
    if (path.startsWith(`/games/${FINAL}/certificates/`)) return json(route, { error: { code: 'NOT_FOUND', message: 'No certificate.' } }, 404);
    return route.fallback();
  });
  return cert;
}
