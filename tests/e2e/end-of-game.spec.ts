/** End-of-game moments (spec 014) in a real browser, from fixture API responses (see fixtures/end-of-game.ts). */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { FINAL, ME, mockEndOfGame, runningAnimations } from './fixtures/end-of-game.js';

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

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('end-of-game moments', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  });

  test('reveal and debrief: play on every page load, with Show again at rest', async ({ page }) => {
    const f = await mockEndOfGame(page);
    await page.goto(`/history/${FINAL}`);
    // Every machine I did not destroy is outlined, one at a time, with a caption.
    const reveal = page.getByRole('region', { name: 'Fleet revealed' });
    await expect(reveal).toBeVisible();
    await expect(page.locator('.board__outline')).toHaveCount(f.fleet.length - 1);
    await expect(reveal).toContainText(`${f.fleet[1]!.name}:`);
    await expect(reveal).toContainText('found 1 of');
    await expect(reveal).toContainText('never found');
    // Then the debrief, with the best contact on my own card.
    const card = page.getByRole('article', { name: new RegExp(`Debrief for ${ME}`) });
    await expect(card).toBeVisible({ timeout: 10_000 });
    await expect(card).toContainText('2 of 4');
    await expect(card).toContainText('14 (club average 15.5)');
    await expect(card).toContainText('9 from 41 shots (22%)');
    await expect(card).toContainText('DL1AAA');
    await expect(page.getByText(/Fleet verified: matches the commitment published on 1 Nov 2026\./)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Next battle' })).toContainText('December 2026');

    // Not remembered: a reload plays the reveal again; once it is done, Show again is offered.
    await page.reload();
    // Skip and Show again sit in the board's caption, above the grid the outlines play on.
    const controls = page.locator('.board__caption').first();
    await expect(controls.getByRole('button', { name: 'Skip' })).toBeVisible();
    await expect(page.locator('.board__outline')).toHaveCount(f.fleet.length - 1);
    const again = controls.getByRole('button', { name: 'Show again' });
    await expect(again).toBeVisible({ timeout: 10_000 });
    const [button, grid] = await Promise.all([again.boundingBox(), page.locator('.board__frame').first().boundingBox()]);
    expect(button!.y + button!.height).toBeLessThanOrEqual(grid!.y);
    await again.click();
    await expect(controls.getByRole('button', { name: 'Skip' })).toBeVisible();
  });

  test('Skip ends the whole sequence', async ({ page }) => {
    await mockEndOfGame(page);
    await page.goto(`/history/${FINAL}`);
    await page.getByRole('button', { name: 'Skip' }).first().click();
    await expect(page.getByRole('article', { name: new RegExp(`Debrief for ${ME}`) })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Podium' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Skip' })).toHaveCount(0);
  });

  test('another player’s board: their debrief without a best contact, nothing plays', async ({ page }) => {
    await mockEndOfGame(page);
    await page.goto(`/history/${FINAL}/G4WIN`);
    const card = page.getByRole('article', { name: /Debrief for G4WIN/ });
    await expect(card).toBeVisible();
    await expect(card).not.toContainText('Best contact');
    await expect(page.locator('body')).not.toContainText(/DL\dAAA|OK1HIT|F\dMISS/);
    await expect(page.getByRole('button', { name: 'Skip' })).toHaveCount(0);
  });

  test('podium and month in numbers; an unrevealed fleet names no square', async ({ page }) => {
    await mockEndOfGame(page);
    await page.goto(`/history/${FINAL}`);
    const steps = page.getByRole('list', { name: 'Podium' }).getByRole('listitem');
    // The podium's turn is last, after the reveal, the debrief and the fleet check; below the fold
    // it then waits, keeping its space, until scrolled into view.
    await expect(page.getByText(/Fleet verified/)).toBeVisible({ timeout: 12_000 });
    await expect(page.getByRole('button', { name: 'Skip' })).toHaveCount(0, { timeout: 12_000 });
    await expect(steps).toHaveCount(0);
    await page.locator('.moment:has(.podium)').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect(page.getByRole('button', { name: 'Skip' })).toBeVisible(); // it plays now
    await expect(steps).toHaveCount(2); // 1st, then two players tied for 2nd sharing a step
    await expect(steps.first()).toContainText('G4WIN');
    await expect(steps.nth(1)).toContainText(`${ME}, G4TIE`);
    await expect(page.locator('.podium .stamp')).toHaveCount(1); // VICTORY on the winner only
    // Not remembered: after a reload the podium plays again once it is in view.
    await page.reload();
    await expect(page.getByRole('article', { name: new RegExp(`Debrief for ${ME}`) })).toBeVisible();
    await expect(steps).toHaveCount(0);
    await page.locator('.moment:has(.podium)').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect(page.getByRole('button', { name: 'Skip' })).toBeVisible();
    await expect(steps).toHaveCount(2);
    const numbers = page.getByRole('region', { name: 'Month in numbers' });
    await expect(numbers).toContainText('Squares nobody played');
    await expect(numbers).toContainText('Most-shot square');

    await page.unrouteAll();
    await mockEndOfGame(page, { final: { rules: { revealFleetOnCompletion: false } } });
    await page.goto(`/history/${FINAL}`);
    await expect(page.getByText('The organiser chose not to reveal this fleet.')).toBeVisible();
    const secret = page.getByRole('region', { name: 'Month in numbers' });
    await expect(secret).toContainText('First hit');
    await expect(secret).not.toContainText(/[A-R]{2}\d{2}/);
    await expect(page.getByRole('article', { name: new RegExp(`Debrief for ${ME}`) })).toBeVisible();
  });

  test('fleet destroyed: sweep, stamp, message and badge, then at rest', async ({ page }) => {
    await mockEndOfGame(page, {
      current: {
        board: (fleet) => ({
          fleetDestroyedAt: '2026-12-14T18:42:00Z',
          qsosToFinalScore: 87,
          achievements: ['first_destroyed', 'three_destroyed', 'fleet_destroyed'],
          destroyed: fleet.map((m) => ({
            ordinal: m.ordinal,
            type: m.type,
            name: m.name,
            length: m.length,
            cells: m.cells,
            destroyedAt: '2026-12-14T18:42:00Z',
          })),
          fleetStatus: fleet.map((m) => ({ ordinal: m.ordinal, type: m.type, name: m.name, length: m.length, destroyed: true })),
        }),
      },
    });
    await page.goto('/board');
    const moment = page.getByRole('region', { name: 'Fleet destroyed' });
    await expect(moment).toContainText('All targets destroyed at 14 Dec 18:42 UTC.');
    await expect(moment).toContainText('87 of your 250 contacts');
    await expect(page.locator('.board__stamp .stamp')).toContainText('All targets destroyed');
    await expect(page.locator('.board--dim')).toBeVisible();
    await expect(page.getByText('Entire fleet destroyed')).toBeVisible();
    // The previous month is final: a link to its debrief.
    await expect(page.getByRole('link', { name: 'see your debrief' })).toHaveAttribute('href', `/history/${FINAL}`);
    // Not remembered: a reload plays it again, then it rests with Show again.
    await page.reload();
    const controls = page.locator('.board__caption').first();
    await expect(controls.getByRole('button', { name: 'Skip' })).toBeVisible();
    await expect(controls.getByRole('button', { name: 'Show stamp again' })).toBeVisible({ timeout: 10_000 });
  });

  test('team month: the honour roll', async ({ page }) => {
    await mockEndOfGame(page, {
      current: {
        rules: { hitMode: 'team' },
        board: (fleet, rules) => ({
          fleetDestroyedAt: '2026-12-20T20:00:00Z',
          destroyed: fleet.map((m, i) => ({
            ordinal: m.ordinal,
            type: m.type,
            name: m.name,
            length: m.length,
            cells: m.cells,
            destroyedAt: `2026-12-${String(10 + i).padStart(2, '0')}T20:00:00Z`,
            destroyedBy: i % 2 ? 'G4TEAM' : ME,
          })),
          cells: Array.from({ length: 100 }, (_, index) => {
            const m = fleet.find((x) => x.cells.includes(index));
            return {
              index,
              label: '',
              square: '',
              state: m ? ('destroyed' as const) : ('unplayed' as const),
              blocked: rules.mask.cells[index] !== '1',
              ...(m
                ? { machineType: m.type, machineName: m.name, hitBy: m.ordinal % 2 ? ['G4TEAM', 'G4THIRD'] : [ME], claimedAt: '2026-12-10T00:00:00Z' }
                : {}),
            };
          }),
        }),
      },
    });
    // Before every paint in the first 2 s (the board replay), note whether the honour roll is on the
    // page: it waits for the replay and the fleet-destroyed moment, so it must never be painted early.
    await page.addInitScript(() => {
      const w = window as unknown as { rollPaints: number };
      w.rollPaints = 0;
      const until = performance.now() + 2000;
      const look = () => {
        if (document.querySelector('[aria-label="Honour roll"]')) w.rollPaints++;
        if (performance.now() < until) requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await page.goto('/board');
    const roll = page.getByRole('region', { name: 'Honour roll' });
    await expect(page.getByRole('grid')).toBeVisible();
    await page.waitForTimeout(2000);
    expect(await page.evaluate(() => (window as unknown as { rollPaints: number }).rollPaints)).toBe(0);
    // It then plays (about 5 s after load): every check waits for the whole sequence, not just 5 s.
    for (const c of [ME, 'G4TEAM', 'G4THIRD', 'destroyed by G4TEAM']) await expect(roll).toContainText(c, { timeout: 15_000 });
    await expect(page.getByRole('region', { name: 'Fleet destroyed' })).toContainText('The club destroyed the whole fleet');
  });

  test('out of ammunition', async ({ page }) => {
    await mockEndOfGame(page, {
      current: { board: () => ({ counters: { ...emptyCounters(), consumedQsos: 250, remainingAllowance: 0, score: 23 } }) },
    });
    await page.goto('/board');
    await expect(page.locator('.ammo')).toContainText('250 / 250');
    await expect(page.getByRole('region', { name: 'Out of ammunition' })).toContainText(
      'Your 250 contacts are used up. Your board is locked in at 23 points. Your rank can still change as others upload.',
    );
  });

  test('cease fire: countdown and the upload reminder', async ({ page }) => {
    await mockEndOfGame(page, { current: { state: 'closed' } });
    await page.goto('/board');
    const notice = page.locator('.ceasefire');
    await expect(notice).toContainText('CEASE FIRE');
    await expect(notice).toContainText('Uploads close in');
    await expect(notice).toContainText('Your last upload was on 26 Dec.');
  });

  test('reduced motion: final states at once, nothing moves, no Show again', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockEndOfGame(page, {
      current: {
        board: (fleet) => ({
          fleetDestroyedAt: '2026-12-14T18:42:00Z',
          achievements: ['fleet_destroyed'],
          counters: { ...emptyCounters(), consumedQsos: 250, remainingAllowance: 0 },
          destroyed: fleet.map((m) => ({
            ordinal: m.ordinal,
            type: m.type,
            name: m.name,
            length: m.length,
            cells: m.cells,
            destroyedAt: '2026-12-14T18:42:00Z',
          })),
        }),
      },
    });
    for (const path of ['/board', `/history/${FINAL}`]) {
      await page.goto(path);
      await page.locator('main h1').waitFor();
      await expect(page.locator('.moment').first()).toBeVisible();
      await page.waitForTimeout(300);
      expect(await runningAnimations(page), path).toBe(0);
      await expect(page.getByRole('button', { name: /^Show (stamp )?again$/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Skip' })).toHaveCount(0);
    }
    await expect(page.getByRole('article', { name: new RegExp(`Debrief for ${ME}`) })).toBeVisible();
  });

  for (const width of [360, 1280])
    test(`accessibility at ${width} px: axe, no sideways scrolling`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockEndOfGame(page, {
        current: { board: () => ({ fleetDestroyedAt: '2026-12-14T18:42:00Z', achievements: ['fleet_destroyed'] }) },
      });
      for (const path of ['/board', `/history/${FINAL}`]) {
        await page.goto(path);
        await page.locator('.moment').first().waitFor();
        expect(await overflow(page), path).toBeLessThanOrEqual(1);
        expect(await serious(page), `${path} playing`).toEqual([]);
        const skip = page.getByRole('button', { name: 'Skip' });
        // The moment can finish (and remove Skip) while axe runs: click only if it's still there.
        if (await skip.count())
          await skip
            .first()
            .click({ timeout: 3000 })
            .catch(() => undefined);
        await expect(skip).toHaveCount(0);
        expect(await overflow(page), path).toBeLessThanOrEqual(1);
        expect(await serious(page), `${path} at rest`).toEqual([]);
      }
    });
});

function emptyCounters() {
  return {
    eligibleQsos: 20,
    consumedQsos: 20,
    remainingAllowance: 230,
    onBoardContacts: 20,
    uniqueShots: 20,
    duplicateSquareContacts: 0,
    missingLocator: 0,
    outOfBoard: 0,
    takenSquares: 0,
    lateUploads: 0,
    hits: 0,
    machinesDestroyed: 0,
    score: 0,
  };
}
