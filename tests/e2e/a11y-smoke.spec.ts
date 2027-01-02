import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { adminTool, joinOnly, joinWithLog, uniqueCallsign } from './helpers.js';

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

  test('a11y: the organiser area passes axe, fits a narrow phone and works by keyboard (spec 020)', async ({ page }) => {
    const [me, them] = [uniqueCallsign(), uniqueCallsign()];
    await joinOnly(page, them);
    await page.context().clearCookies();
    await joinOnly(page, me);
    adminTool('organiser', 'add', me);
    await page.setViewportSize({ width: 360, height: 740 });
    // This site has no club logo of its own: answer as one that has.
    await page.route('**/api/v1/club/logo*', (r) =>
      r.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="100"><rect width="320" height="100"/></svg>',
      }),
    );
    await page.route('**/api/v1/config', async (r) => {
      const res = await r.fetch();
      await r.fulfill({ response: res, json: { ...(await res.json()), clubLogoUrl: '/api/v1/club/logo?v=1' } });
    });
    const check = async (what: string) => {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, what).toBeLessThanOrEqual(1);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(serious.map((v) => `${what}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    };
    for (const [path, loaded] of [
      ['/organiser', 'Needs attention'],
      ['/organiser/organisers', 'Add an organiser'],
      ['/organiser/accounts', 'Accounts'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: loaded })).toBeVisible();
      await expect(page.getByText('Loading…')).toHaveCount(0);
      await check(path);
      // The Menu button covers no part of the club logo.
      const logo = (await page.locator('.brand__plate').boundingBox())!;
      const menu = (await page.getByRole('button', { name: 'Menu' }).boundingBox())!;
      expect(logo.x + logo.width, 'club logo').toBeLessThanOrEqual(menu.x);
      // What can be changed is on the screen without scrolling the table sideways.
      if (path === '/organiser/organisers')
        for (const button of await page.getByRole('button', { name: /^(Remove|Give up)/ }).all()) {
          const box = (await button.boundingBox())!;
          expect(box.x + box.width, 'organiser button').toBeLessThanOrEqual(360);
        }
    }

    // From the list to a finished change without a mouse.
    await page.getByLabel('Callsign or alias').focus();
    await page.keyboard.type(them);
    await page.getByRole('link', { name: them }).focus();
    await page.keyboard.press('Enter');
    const open = page.getByRole('button', { name: 'Change the fog handicap' });
    await expect(open).toBeVisible();
    await check('account');
    for (const name of ['Delete the account', 'Change the fog handicap']) {
      const button = page.getByRole('button', { name, exact: true });
      await button.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByLabel('Reason')).toBeVisible();
      await check(name);
      await page.getByRole('button', { name: 'Cancel' }).focus();
      await page.keyboard.press('Enter');
      await expect(button).toBeFocused();
    }
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Fog handicap', { exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.type('won twice');
    await page.keyboard.press('Enter');
    await expect(page.getByText(`${them} now plays with a fog handicap.`)).toBeFocused();
    adminTool('organiser', 'remove', me, '--confirm', me);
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
