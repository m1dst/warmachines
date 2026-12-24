/** Fog handicaps (spec 018) in a real browser, from fixture API responses (see fixtures/end-of-game.ts). */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { LeaderboardEntry, LeaderboardResponse } from '@war-machines/shared';
import { FINAL, ME, NEXT, mockEndOfGame, type Fixtures } from './fixtures/end-of-game.js';
import { mockCertificates } from './fixtures/certificates.js';

const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) =>
        `${v.id}: ${v.nodes
          .map((n) => n.target.join(' '))
          .slice(0, 3)
          .join(', ')}`,
    );

/** As the Worker serves G4ME's board under a thick fog handicap in a month with no fog of its own. */
function thickHandicap(f: Fixtures): void {
  f.myCurrent.handicap = 'thick';
  f.myCurrent.game = { ...f.current, fog: 'thick', rulesHash: null, rules: { ...f.current.rules, mask: null } };
  f.myCurrent.cells = f.myCurrent.cells.map((c, i) => ({ ...c, blocked: false, state: i % 17 === 3 ? ('fired' as const) : ('unplayed' as const) }));
  f.myCurrent.counters = {
    ...f.myCurrent.counters,
    uniqueShots: null,
    duplicateSquareContacts: null,
    takenSquares: null,
    hits: null,
    machinesDestroyed: null,
    score: null,
  };
  f.myCurrent.rank = null;
}

const entry = (rank: number | null, callsign: string, handicap: LeaderboardEntry['handicap'], score: number | null): LeaderboardEntry => ({
  rank,
  callsign,
  score,
  uniqueShots: score === null ? null : 20,
  hits: score === null ? null : 6,
  machinesDestroyed: score === null ? null : 1,
  consumedQsos: 40,
  shotsFired: 31,
  qsosToFinalScore: null,
  lastScoringAt: null,
  achievements: [],
  handicap,
});

test.describe('fog handicap', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  });

  test('a thick handicap: the status line, fog layers, fired squares and a badge; the leaderboard lists the player "In the fog"', async ({ page }) => {
    const f = await mockEndOfGame(page);
    thickHandicap(f);
    const lb: LeaderboardResponse = {
      game: f.current,
      provisional: true,
      fogged: false,
      boardsAvailable: false,
      generatedAt: f.current.startsAt,
      entries: [entry(1, 'G4ABC', 'fog', 42), entry(2, 'G4XYZ', null, 30), entry(null, ME, 'thick', null)],
    };
    await page.route(`**/api/v1/games/${NEXT}/leaderboard`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(lb) }),
    );

    await page.goto('/board');
    const board = page.locator('.board--thick-fog').first();
    await expect(board).toBeVisible();
    await expect(board.getByRole('status')).toContainText('You are playing under a thick fog handicap');
    await expect(board.locator('.fog')).toHaveCount(3);
    await expect(board.locator('.cell--fired').first()).toBeVisible();
    await expect(page.locator('.handicap-badge--thick').first()).toBeVisible();
    expect(await serious(page)).toEqual([]);

    await page.goto('/leaderboard');
    const table = page.getByRole('region', { name: /Leaderboard table/ });
    await expect(table).toContainText('Players with a thick fog handicap are not ranked until the results are final');
    await expect(table.getByRole('columnheader', { name: 'In the fog' })).toBeVisible();
    await expect(table).toContainText('Hidden in the fog (31 shots fired)');
    await expect(table.locator('.handicap-badge--fog')).toHaveCount(1);
    await expect(table.locator('.handicap-badge--thick')).toHaveCount(1);
    expect(await serious(page)).toEqual([]);
  });

  test('a banner tells the player about their handicap on every page, until dismissed', async ({ page }) => {
    await mockEndOfGame(page);
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          authenticated: true,
          principal: {
            playerId: 2,
            callsign: ME,
            aliases: [],
            status: 'active',
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            fogHandicap: 'thick',
            fogHandicapSince: '2026-11-15T12:00:00Z',
          },
        }),
      }),
    );
    await page.goto('/leaderboard');
    const banner = page.getByRole('region', { name: 'Your fog handicap' });
    await expect(banner).toContainText('You are playing under a thick fog handicap, set by the organisers.');
    expect(await serious(page)).toEqual([]);
    await page.goto('/help');
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Dismiss the fog handicap notice' }).click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole('region', { name: 'Your fog handicap' })).toHaveCount(0);
  });

  test('the handicap lifts on every visit to the finalised month', async ({ page }) => {
    const f = await mockEndOfGame(page);
    f.myFinal.handicap = 'thick';
    await page.goto(`/history/${FINAL}`);
    await expect(page.getByText('Your thick fog handicap has cleared. Here is what really happened.').first()).toBeVisible();
    // The fog waits on the board until it is scrolled into view, then lifts.
    await page.locator('.board').first().scrollIntoViewIfNeeded();
    await expect(page.locator('.board--fog-clearing').first()).toBeVisible();
    // Not remembered: it lifts again on the next visit.
    await page.reload();
    await expect(page.getByText('Your thick fog handicap has cleared. Here is what really happened.').first()).toBeVisible();
    // The fog waits on the board until it is scrolled into view, then lifts.
    await page.locator('.board').first().scrollIntoViewIfNeeded();
    await expect(page.locator('.board--fog-clearing').first()).toBeVisible();
  });

  test('the certificate names the handicap', async ({ page }) => {
    await mockCertificates(page, { change: (c) => ({ ...c, handicap: 'thick' }) });
    await page.goto(`/certificates/${FINAL}/${ME}`);
    await expect(page.locator('.certificate__facts')).toContainText(/Handicap\s*Played under a thick fog handicap/);
    await expect(page.getByRole('img', { name: new RegExp(`Certificate: ${ME}`) })).toContainText('Played under a thick fog handicap');
    expect(await serious(page)).toEqual([]);
  });
});
