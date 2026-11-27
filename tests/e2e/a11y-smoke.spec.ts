import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { joinWithLog, uniqueCallsign } from './helpers.js';

test.describe('smoke and accessibility', () => {
  test('smoke: every public page renders without horizontal overflow', async ({ page }) => {
    for (const path of ['/', '/join', '/signin', '/recover', '/leaderboard', '/history', '/help', '/options', '/nowhere']) {
      await page.goto(path);
      await expect(page.locator('main h1')).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(1);
    }
  });

  test('a11y: public pages have no serious axe violations', async ({ page }) => {
    for (const path of ['/', '/join', '/signin', '/leaderboard', '/help', '/options']) {
      await page.goto(path);
      await page.locator('main h1').waitFor();
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(serious.map((v) => `${path}: ${v.id} — ${v.nodes.length} nodes`)).toEqual([]);
    }
  });

  test('a11y: the battle board is keyboard operable and passes axe', async ({ page }) => {
    await joinWithLog(page, uniqueCallsign());
    await page.goto('/board');
    const grid = page.getByRole('grid');
    await expect(grid).toBeVisible();
    const first = page.getByRole('button', { name: /^A1, square/ });
    await first.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('button', { name: /^B1, square/ })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: /^B2, square/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.board__details')).toContainText('JO21');
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(
      serious.map(
        (v) =>
          `${v.id}: ${v.nodes
            .map((n) => n.target.join(' '))
            .slice(0, 3)
            .join(', ')}`,
      ),
    ).toEqual([]);
  });

  test('API security headers and hidden fleet are not served to the browser', async ({ request, page }) => {
    const res = await request.get('/api/v1/games/current');
    expect(res.headers()['content-security-policy']).toContain("default-src 'none'");
    const body = await res.text();
    expect(body).not.toMatch(/fleet_seed|cells_json/);
    const fleet = await request.get('/api/v1/games/current'.replace('current', JSON.parse(body).id) + '/fleet');
    expect(fleet.status()).toBe(403);
    const html = await page.goto('/');
    expect(html!.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  });
});
