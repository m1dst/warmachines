import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { joinWithLog, uniqueCallsign } from './helpers.js';

test.describe('smoke and accessibility', () => {
  test('smoke: every public page renders without horizontal overflow', async ({ page }) => {
    for (const path of ['/', '/join', '/signin', '/recover', '/leaderboard', '/history', '/help', '/options', '/privacy', '/nowhere']) {
      await page.goto(path);
      await expect(page.locator('main h1')).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(1);
    }
  });

  test('a11y: public pages have no serious axe violations', async ({ page }) => {
    for (const path of ['/', '/join', '/signin', '/leaderboard', '/help', '/options', '/privacy']) {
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

  test("CSP: no page breaks the policy (style-src 'self', no 'unsafe-inline')", async ({ page }) => {
    // Collected in the page from the first script on, across navigations.
    await page.addInitScript(() => {
      const w = window as unknown as { __csp: string[] };
      w.__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI || 'inline'}`));
    });
    const seen: string[] = [];
    const visit = async (path: string) => {
      await page.goto(path);
      await page.locator('main h1').waitFor();
      await page.waitForTimeout(1500); // let animations (inline custom properties) run
      seen.push(...(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).map((v) => `${path}: ${v}`));
    };
    for (const path of ['/', '/join', '/signin', '/leaderboard', '/history', '/help', '/options', '/privacy']) await visit(path);
    await joinWithLog(page, uniqueCallsign());
    for (const path of ['/board', '/upload', '/profile', '/leaderboard']) await visit(path);
    expect(seen).toEqual([]);
  });

  test('CSP: allows the Cloudflare Web Analytics beacon and its report when a token is set', async ({ page }) => {
    await page.route('**/api/v1/config', async (route) => {
      const real = (await (await route.fetch()).json()) as Record<string, unknown>;
      await route.fulfill({ json: { ...real, analyticsToken: 'a'.repeat(32) } });
    });
    // Stand-ins: nothing reaches Cloudflare, but the browser still applies the policy to both requests.
    await page.route('https://static.cloudflareinsights.com/beacon.min.js', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: "void fetch('https://cloudflareinsights.com/cdn-cgi/rum', { method: 'POST', mode: 'no-cors', body: '{}' });",
      }),
    );
    await page.route('https://cloudflareinsights.com/cdn-cgi/rum', (route) => route.fulfill({ status: 204 }));
    const report = page.waitForRequest('https://cloudflareinsights.com/cdn-cgi/rum');
    await page.goto('/privacy');
    await report;
    await expect(page.getByRole('heading', { name: 'Visitor statistics' })).toBeVisible();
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
