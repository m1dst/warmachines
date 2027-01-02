/** The organiser area in a real browser, on a real local database (spec 020). */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { adminTool, joinOnly, uniqueCallsign } from './helpers.js';

const link = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Organiser' });

/** A member in a browser of their own. */
async function member(browser: Browser, callsign = uniqueCallsign()) {
  const page = await (await browser.newContext()).newPage();
  return { page, callsign, key: await joinOnly(page, callsign) };
}

test('US1: the command line makes the first organiser, who adds another and is then removed', async ({ browser }) => {
  const [first, second] = [await member(browser), await member(browser)];
  await first.page.goto('/organiser');
  await expect(first.page.getByRole('heading', { name: 'Square not found' })).toBeVisible();
  await expect(link(first.page)).toHaveCount(0);

  adminTool('organiser', 'add', first.callsign);
  await first.page.reload(); // no new sign-in needed
  await expect(link(first.page)).toBeVisible();
  await first.page.goto('/organiser/organisers');
  await first.page.getByRole('button', { name: 'Add an organiser' }).click();
  await first.page.getByLabel('Their callsign').fill(second.callsign);
  await first.page.getByLabel('Reason').fill('new committee member');
  await first.page.getByLabel('Your own access key').fill(first.key);
  await first.page.getByRole('button', { name: 'Add organiser' }).click();
  await expect(first.page.getByText(`${second.callsign} is now an organiser.`)).toBeVisible();

  await second.page.goto('/organiser/organisers');
  await second.page.getByRole('button', { name: `Remove ${first.callsign}` }).click();
  await second.page.getByLabel('Reason').fill('left the committee');
  await second.page.getByRole('button', { name: `Remove ${first.callsign} as organiser` }).click();
  await expect(second.page.getByText(`${first.callsign} is no longer an organiser.`)).toBeVisible();

  // The first one's very next request is refused, and they are still signed in.
  await first.page.getByRole('navigation', { name: 'Organiser area' }).getByRole('link', { name: 'Organisers' }).click();
  await first.page.reload();
  await expect(first.page.getByRole('heading', { name: 'Square not found' })).toBeVisible();
  await expect(link(first.page)).toHaveCount(0);
  await expect(first.page.getByRole('link', { name: first.callsign })).toBeVisible();
  adminTool('organiser', 'remove', second.callsign, '--confirm', second.callsign);
});
