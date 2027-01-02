import { expect, test } from '@playwright/test';
import { STANDARD_CONTACTS, adifForCurrentMonth, joinWithLog, uniqueCallsign } from './helpers.js';

test.describe('member journey', () => {
  test('first upload registers, shows the key once, imports and shows the board', async ({ page }) => {
    const callsign = uniqueCallsign();
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Hunt the hidden fleet');
    await page.getByRole('link', { name: 'Join with your first log' }).click();
    await expect(page).toHaveURL(/\/join$/);

    await page.getByLabel('Your callsign').fill(callsign.toLowerCase());
    await page
      .getByTestId('adif-input')
      .setInputFiles({ name: 'wsjtx_log.adi', mimeType: 'text/plain', buffer: adifForCurrentMonth(callsign, STANDARD_CONTACTS) });
    const preview = page.getByRole('region', { name: 'Import preview' });
    await expect(preview).toContainText('Records in file');
    await expect(preview.locator('dd').nth(0)).toHaveText('10');
    await expect(preview.locator('dd').nth(1)).toHaveText('0'); // every mode counts by default (the FT4 contact too)
    await expect(preview).toContainText('8 distinct squares'); // JO31, JO40, JN18, JO70, JN45, JN76 (FT4), JN97, JN88

    await page.getByRole('button', { name: 'Register and upload' }).click();
    const keyText = (await page.getByTestId('access-key').textContent())!.trim();
    expect(keyText).toMatch(/^WM-[0-9A-Z]{4}(-[0-9A-Z]{4}){5}-[0-9A-Z]{2}$/);
    const cont = page.getByRole('button', { name: 'Continue' });
    await expect(cont).toBeDisabled();
    await page.getByLabel('I have saved my access key somewhere safe').check();
    await cont.click();
    await expect(page.getByRole('heading', { name: 'Upload complete' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Upload complete' })).toContainText('10 new contacts');

    await page.getByRole('link', { name: 'View my battle board' }).click();
    await expect(page.getByRole('heading', { name: 'My battle board' })).toBeVisible();
    await expect(page.locator('.counter').filter({ hasText: 'QSOs used' })).toContainText('9 / 250'); // SP3GGG has no locator: ignored
    await expect(page.locator('.counter').filter({ hasText: 'Missing locator' })).toContainText('1');
    await expect(page.locator('.counter').filter({ hasText: 'Outside board' })).toContainText('1');
    // Shots are rendered as misses or hits; B? JO31 is C2 on the default board.
    const c2 = page.getByRole('button', { name: /^C2, square JO31: (Miss|Hit|Destroyed)/ });
    await expect(c2).toBeVisible();
  });

  test('a remembered access key signs the member back in until they sign out', async ({ page, browser }) => {
    const callsign = uniqueCallsign();
    const key = await joinWithLog(page, callsign);

    const device = await browser.newContext();
    const p2 = await device.newPage();
    await p2.goto('/signin');
    await p2.getByLabel('Callsign').fill(callsign);
    await p2.getByLabel('Access key', { exact: true }).fill(key);
    await p2.getByLabel('Remember my access key on this device').check();
    await p2.getByRole('button', { name: 'Sign in' }).click();
    await expect(p2.getByRole('heading', { name: 'My battle board' })).toBeVisible();
    const nav = p2.getByRole('navigation', { name: 'Main' });

    // The session cookie goes (e.g. it expired): the remembered key signs the member in again.
    await device.clearCookies();
    await p2.goto('/');
    await expect(nav.getByRole('link', { name: callsign })).toBeVisible();

    // Signing out forgets the key: no automatic sign-in afterwards.
    await nav.getByRole('link', { name: callsign }).click();
    await p2.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(nav.getByRole('link', { name: 'Sign in' })).toBeVisible();
    await device.clearCookies();
    await p2.goto('/');
    await expect(nav.getByRole('link', { name: 'Sign in' })).toBeVisible();
    expect(await p2.evaluate(() => window.localStorage.getItem('wm.rememberedKey.v1'))).toBeNull();
    await device.close();
  });

  test('returning member signs in on a new device and repeat uploads never double count', async ({ page, browser }) => {
    const callsign = uniqueCallsign();
    const key = await joinWithLog(page, callsign);

    const device = await browser.newContext();
    const p2 = await device.newPage();
    await p2.goto('/signin');
    await p2.getByLabel('Callsign').fill(callsign);
    await p2.getByLabel('Access key', { exact: true }).fill(key.toLowerCase());
    await p2.getByRole('button', { name: 'Sign in' }).click();
    await expect(p2.getByRole('heading', { name: 'My battle board' })).toBeVisible();

    // Upload the same log again plus one new contact.
    await p2.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Upload' }).click();
    await p2.getByTestId('adif-input').setInputFiles({
      name: 'wsjtx_log.adi',
      mimeType: 'text/plain',
      buffer: adifForCurrentMonth(callsign, [...STANDARD_CONTACTS, { call: 'PA0KKK', grid: 'JO22' }]),
    });
    await p2.getByRole('button', { name: 'Upload contacts' }).click();
    const done = p2.getByRole('status').filter({ hasText: 'Upload complete' });
    await expect(done).toContainText('1 new contact');
    await expect(done).toContainText('10 duplicates ignored');

    // Wrong key is rejected without revealing whether the callsign exists.
    const p3 = await (await browser.newContext()).newPage();
    await p3.goto('/signin');
    await p3.getByLabel('Callsign').fill(callsign);
    await p3.getByLabel('Access key', { exact: true }).fill('WM-0000-0000-0000-0000-0000-0000-00');
    await p3.getByRole('button', { name: 'Sign in' }).click();
    await expect(p3.getByRole('alert')).toContainText('Callsign or access key is incorrect');
    await device.close();
  });

  test('a new access key needs the current one', async ({ page }) => {
    const callsign = uniqueCallsign();
    const key = await joinWithLog(page, callsign);
    await page.goto('/profile');
    const open = page.getByRole('button', { name: 'Issue a new access key' });
    await open.click();
    const current = page.getByLabel('Current access key');
    await expect(current).toBeFocused();
    await current.fill('WM-0000-0000-0000-0000-0000-0000-00');
    await page.getByRole('button', { name: 'Replace my key' }).click();
    await expect(page.getByRole('alert')).toContainText('That is not your current access key');
    await expect(page.getByTestId('access-key')).toHaveCount(0);

    await current.fill(key);
    await page.getByRole('button', { name: 'Replace my key' }).click();
    const next = (await page.getByTestId('access-key').textContent())!.trim();
    expect(next).not.toBe(key);
    await page.getByLabel('I have saved my access key somewhere safe').check();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(current).toHaveCount(0);
    await expect(open).toBeFocused();
  });

  test('leaderboard, history, profile and sign-out', async ({ page }) => {
    const callsign = uniqueCallsign();
    await joinWithLog(page, callsign);
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Leaderboard' }).click();
    await expect(page.getByRole('heading', { name: 'Leaderboard' })).toBeVisible();
    await expect(page.getByRole('table')).toContainText(callsign);
    await expect(page.getByText(/Provisional/)).toBeVisible();

    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'History' }).click();
    await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
    await page.locator('.card a').first().click();
    await expect(page.getByText('The fleet is revealed after the month is finalised.')).toBeVisible();

    await page.getByRole('link', { name: callsign }).click();
    await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible();
    await expect(page.getByRole('table')).toContainText('wsjtx_log.adi');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Join with your first log' })).toBeVisible();
    await page.goto('/board');
    await expect(page.getByRole('heading', { name: 'Sign in required' })).toBeVisible();
  });

  test('rules page reflects the active game snapshot', async ({ page }) => {
    await page.goto('/help');
    await expect(page.getByRole('heading', { name: 'Rules & help' })).toBeVisible();
    await expect(page.getByRole('region', { name: /What counts in/ })).toContainText('earliest 250 QSOs');
    await expect(page.getByText('Command Vehicle: 4 squares in a straight line')).toBeVisible();
  });
});
