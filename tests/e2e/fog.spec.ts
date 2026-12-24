/** Fog and thick fog (spec 017) in a real browser, from fixture API responses (see fixtures/end-of-game.ts). */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { LeaderboardResponse } from '@war-machines/shared';
import { FINAL, ME, NEXT, mockEndOfGame, runningAnimations, type Fixtures } from './fixtures/end-of-game.js';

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

/** Every request for a map file (the lazily loaded region outlines). */
function geoRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    if (/(uk-europe|central-europe)[^/]*\.(js|json)/.test(r.url())) seen.push(r.url());
  });
  return seen;
}

/** As the Worker serves a fogged board: nothing blocked, and in thick fog a few squares just "fired". */
function fogBoard(f: Fixtures, thick: boolean): void {
  f.myCurrent.cells = f.myCurrent.cells.map((c, i) => ({ ...c, blocked: false, ...(thick && i % 17 === 3 ? { state: 'fired' as const } : {}) }));
  if (thick) {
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
}

test.describe('fog', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  });

  test('without fog the map is fetched (the check below means something)', async ({ page }) => {
    const geo = geoRequests(page);
    await mockEndOfGame(page);
    await page.goto('/board');
    await expect(page.locator('.board').first()).toBeVisible();
    await expect.poll(() => geo.length).toBeGreaterThan(0);
  });

  test('fog: status line, drifting layers, readable labels, no map', async ({ page }) => {
    const geo = geoRequests(page);
    const f = await mockEndOfGame(page, { current: { rules: { fog: 'fog' } } });
    fogBoard(f, false);
    await page.goto('/board');
    const board = page.locator('.board--fog').first();
    await expect(board).toBeVisible();
    await expect(board.getByRole('status')).toContainText('Fog: the map and the deployable squares are hidden');
    await expect(board.locator('.fog')).toHaveCount(2);
    await expect(board.locator('.board__collabels')).toBeVisible();
    await expect(page.getByText('Map layer')).toHaveCount(0);
    await expect(page.locator('.map-land')).toHaveCount(0);
    expect(await runningAnimations(page)).toBeGreaterThan(0);
    expect(geo).toEqual([]);
    // Hits and score are shown as normal in plain fog.
    await expect(page.getByText('Hidden in the fog')).toHaveCount(0);
    expect(await serious(page)).toEqual([]);
  });

  test('thick fog: fired squares, hidden results, a leaderboard without scores', async ({ page }) => {
    const geo = geoRequests(page);
    const f = await mockEndOfGame(page, { current: { rules: { fog: 'thick' } } });
    fogBoard(f, true);
    const fogged: LeaderboardResponse = {
      game: f.current,
      provisional: true,
      fogged: true,
      boardsAvailable: false,
      generatedAt: f.current.startsAt,
      entries: ['G4ABC', ME, 'G4XYZ'].map((callsign, i) => ({
        rank: null,
        callsign,
        score: null,
        uniqueShots: null,
        hits: null,
        machinesDestroyed: null,
        consumedQsos: 40 + i,
        shotsFired: 30 + i,
        qsosToFinalScore: null,
        lastScoringAt: null,
        achievements: [],
        handicap: null,
      })),
    };
    await page.route(`**/api/v1/games/${NEXT}/leaderboard`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fogged) }),
    );

    await page.goto('/board');
    const board = page.locator('.board--thick-fog').first();
    await expect(board).toBeVisible();
    await expect(board.getByRole('status')).toContainText('Thick fog:');
    await expect(board.locator('.fog')).toHaveCount(3);
    await expect(board.locator('.cell--fired').first()).toBeVisible();
    await expect(page.getByText('Hidden in the fog').first()).toBeVisible();
    expect(geo).toEqual([]);
    expect(await serious(page)).toEqual([]);

    await page.goto('/help');
    await expect(page.getByRole('heading', { name: 'Fog', level: 2 })).toBeVisible();
    await expect(page.getByText(/This month is played in thick fog until the results are final/)).toBeVisible();

    await page.goto('/leaderboard');
    const table = page.getByRole('region', { name: /Leaderboard table/ });
    await expect(table).toContainText('Thick fog: scores and ranks are hidden');
    await expect(table.getByRole('columnheader', { name: /Shots fired/ })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: /Score/ })).toHaveCount(0);
    expect(await serious(page)).toEqual([]);
  });

  test('reduced motion: the fog stands still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const f = await mockEndOfGame(page, { current: { rules: { fog: 'thick' } } });
    fogBoard(f, true);
    await page.goto('/board');
    await expect(page.locator('.board--thick-fog .fog').first()).toBeVisible();
    expect(await runningAnimations(page)).toBe(0);
  });

  test('the fog lifts on every visit to the finalised month', async ({ page }) => {
    await mockEndOfGame(page, { final: { rules: { fog: 'thick' } } });
    await page.goto(`/history/${FINAL}`);
    await expect(page.getByText('The fog has cleared. Here is what really happened.').first()).toBeVisible();
    // The fog waits on the board until it is scrolled into view, then lifts.
    await page.locator('.board').first().scrollIntoViewIfNeeded();
    await expect(page.locator('.board--fog-clearing').first()).toBeVisible();
    // Not remembered: it lifts again on the next visit.
    await page.reload();
    await expect(page.getByText('The fog has cleared. Here is what really happened.').first()).toBeVisible();
    // The fog waits on the board until it is scrolled into view, then lifts.
    await page.locator('.board').first().scrollIntoViewIfNeeded();
    await expect(page.locator('.board--fog-clearing').first()).toBeVisible();
  });
});
