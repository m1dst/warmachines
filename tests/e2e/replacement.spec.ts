/**
 * Replacement games (spec 015) in a real browser: December 2026 was ended early on 10 December and
 * replaced by "December 2026 (game 2)". Builds on the end-of-game fixtures (fixtures/end-of-game.ts)
 * with routes for the replaced game and its replacement.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import type { GameDetail, GameSummary } from '@war-machines/shared';
import { FINAL, NEXT, mockEndOfGame } from './fixtures/end-of-game.js';

const SECOND = `${NEXT}b`;
const AT = '2026-12-10T14:00:00Z';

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

async function mockReplacement(page: Page): Promise<void> {
  const f = await mockEndOfGame(page);
  const replaced: GameDetail = {
    ...f.current,
    state: 'completed',
    endsAt: AT,
    submissionClosesAt: AT,
    finalisedAt: AT,
    fleetRevealed: false,
    endedEarly: true,
    replacedByGameId: SECOND,
  };
  const second: GameDetail = {
    ...f.current,
    id: SECOND,
    name: 'December 2026 (game 2)',
    startsAt: AT,
    sequence: 2,
    replacesGameId: NEXT,
    rules: { ...f.current.rules, armour: 2 },
  };
  const summary = (g: GameDetail): GameSummary => {
    const { rules: _r, rulesHash: _h, engineVersion: _e, fleetCommitment: _c, committedAt: _t, rulesChanges: _x, ...rest } = g;
    return rest;
  };
  const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  // Routes added later take precedence over the fixture's.
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    switch (path) {
      case '/config': {
        const base = (await (await route.fetch()).json()) as Record<string, unknown>;
        return json(route, {
          ...base,
          currentGameId: SECOND,
          previousGameId: NEXT,
          openGames: [{ id: SECOND, startsAt: AT, endsAt: second.endsAt, submissionClosesAt: second.submissionClosesAt, qsoAllowance: 250 }],
        });
      }
      case '/games/current':
      case `/games/${SECOND}`:
        return json(route, second);
      case `/games/${SECOND}/leaderboard`:
        return json(route, { ...f.leaderboard, game: second, provisional: true, entries: [], boardsAvailable: false });
      case `/me/games/${SECOND}`:
        return json(route, { ...f.myCurrent, game: second });
      case `/games/${NEXT}`:
        return json(route, replaced);
      case `/games/${NEXT}/leaderboard`:
        return json(route, { ...f.leaderboard, game: replaced, boardsAvailable: false });
      case `/games/${NEXT}/summary`:
        return json(route, { ...f.summary, gameId: NEXT });
      case `/me/games/${NEXT}`:
        return json(route, { ...f.myFinal, game: replaced });
      case '/games/history':
        return json(route, { games: [summary(second), summary(replaced), summary(f.finalGame)] });
      default:
        return route.fallback();
    }
  });
}

test.describe('replacement games', () => {
  test('the board says the game replaced an earlier one, and when', async ({ page }) => {
    await mockReplacement(page);
    await page.goto('/board');
    const note = page.getByRole('note', { name: 'About December 2026 (game 2)' });
    await expect(note).toContainText('This game replaced the earlier December 2026 game on 2026-12-10 14:00 UTC.');
    await expect(note.getByRole('link', { name: 'December 2026' })).toHaveAttribute('href', `/history/${NEXT}`);
    expect(await serious(page)).toEqual([]);
  });

  test('history lists both December games and says which ended early', async ({ page }) => {
    await mockReplacement(page);
    await page.goto('/history');
    const first = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'December 2026', exact: true }) });
    const second = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'December 2026 (game 2)' }) });
    await expect(first).toContainText('Ended early on 2026-12-10 14:00 UTC.');
    await expect(second).toContainText('Replaced the earlier game on 2026-12-10 14:00 UTC.');
    await expect(page.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'November 2026' }) })).not.toContainText('Ended early');
    expect(await serious(page)).toEqual([]);
  });

  test('the replaced game says it ended early and links to its replacement', async ({ page }) => {
    await mockReplacement(page);
    await page.goto(`/history/${NEXT}`);
    const note = page.getByRole('note', { name: 'About December 2026' });
    await expect(note).toContainText('This game was ended early on 2026-12-10 14:00 UTC and replaced by December 2026 (game 2).');
    await expect(note.getByRole('link', { name: 'December 2026 (game 2)' })).toHaveAttribute('href', `/history/${SECOND}`);
    expect(await serious(page)).toEqual([]);
  });

  test('the replacement has its own history page, reached from the history list', async ({ page }) => {
    await mockReplacement(page);
    await page.goto('/history');
    await page.getByRole('link', { name: 'December 2026 (game 2)' }).click();
    await expect(page).toHaveURL(new RegExp(`/history/${SECOND}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'December 2026 (game 2)' })).toBeVisible();
    const note = page.getByRole('note', { name: 'About December 2026 (game 2)' });
    await expect(note).toContainText('This game replaced the earlier December 2026 game on 2026-12-10 14:00 UTC.');
    expect(await serious(page)).toEqual([]);
  });

  test("the home page counts the replacement's allowance from its start", async ({ page }) => {
    await mockReplacement(page);
    await page.goto('/');
    const step = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: '1 · Get on the air' }) });
    await expect(step).toContainText('Make contacts as usual from 2026-12-10 14:00 UTC to the end of the month');
    await expect(step).toContainText('The earliest 250 QSOs since this game started are your ammunition.');
    expect(await serious(page)).toEqual([]);
  });

  test('the earlier month is unaffected', async ({ page }) => {
    await mockReplacement(page);
    await page.goto(`/history/${FINAL}`);
    await expect(page.getByRole('heading', { level: 1, name: 'November 2026' })).toBeVisible();
    await expect(page.getByRole('note', { name: /^About / })).toHaveCount(0);
  });
});
