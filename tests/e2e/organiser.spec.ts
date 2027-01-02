/** The organiser area in a real browser, on a real local database (spec 020). */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { adminTool, joinOnly, uniqueCallsign } from './helpers.js';

const link = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Organiser' });

/** A member in a browser of their own. */
async function joined(browser: Browser, callsign = uniqueCallsign()) {
  const page = await (await browser.newContext()).newPage();
  return { page, callsign, key: await joinOnly(page, callsign) };
}

test('US1: the command line makes the first organiser, who adds another and is then removed', async ({ browser }) => {
  const [first, second] = [await joined(browser), await joined(browser)];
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

/** An organiser, and the page of a member's account opened from the list. */
async function organiserAt(browser: Browser, member: string) {
  const me = await joined(browser);
  adminTool('organiser', 'add', me.callsign);
  await me.page.goto('/organiser/accounts');
  await me.page.getByLabel('Callsign or alias').fill(member.toLowerCase());
  await me.page.getByRole('link', { name: member }).click();
  await expect(me.page.getByRole('heading', { level: 1, name: member })).toBeVisible();
  return me;
}

test('US3: an organiser issues a recovery code, which is gone after a reload, and the member uses a new one', async ({ browser }) => {
  const them = await joined(browser);
  const me = await organiserAt(browser, them.callsign);
  const issue = async () => {
    await me.page.getByRole('button', { name: 'Issue a recovery code' }).click();
    await me.page.getByLabel('Reason').fill('lost the key');
    await me.page.getByLabel('Your own access key').fill(me.key);
    await me.page.getByRole('button', { name: 'Issue the code' }).click();
    return (await me.page.getByTestId('recovery-code').textContent())!.trim();
  };
  const first = await issue();
  await me.page.keyboard.press('Escape');
  await expect(me.page.getByTestId('recovery-code')).toBeVisible();
  await me.page.reload();
  await expect(me.page.getByText('Recovery code issued')).toBeVisible(); // in the history
  expect(await me.page.content()).not.toContain(first);

  const second = await issue();
  await me.page.getByLabel('I have passed it on or saved it').check();
  await me.page.getByRole('button', { name: 'Close' }).click();
  await them.page.goto('/recover');
  await them.page.getByLabel('Callsign').fill(them.callsign);
  await them.page.getByLabel('Recovery code').fill(second);
  await them.page.getByRole('button', { name: /new access key|recover/i }).click();
  await expect(them.page.getByTestId('access-key')).toBeVisible();
  adminTool('organiser', 'remove', me.callsign, '--confirm', me.callsign);
});

test('US4: suspending signs the member out at once, and restoring lets their key work again', async ({ browser }) => {
  const them = await joined(browser);
  const me = await organiserAt(browser, them.callsign);
  const act = async (button: string, submit: string) => {
    await me.page.getByRole('button', { name: button, exact: true }).click();
    await me.page.getByLabel('Reason').fill('wrong claim');
    await me.page.getByRole('button', { name: submit }).click();
  };
  await them.page.goto('/privacy');
  await expect(them.page.getByRole('link', { name: them.callsign })).toBeVisible();
  await act('Suspend', `Suspend ${them.callsign}`);
  await expect(me.page.getByText(`${them.callsign} is suspended.`)).toBeFocused();
  await them.page.reload();
  await expect(them.page.getByRole('link', { name: them.callsign })).toHaveCount(0);

  await act('Restore', `Restore ${them.callsign}`);
  await expect(me.page.getByText(`${them.callsign} can sign in again.`)).toBeFocused();
  await them.page.goto('/signin');
  await them.page.getByLabel('Callsign').fill(them.callsign);
  await them.page.getByLabel('Access key', { exact: true }).fill(them.key);
  await them.page.getByRole('button', { name: 'Sign in' }).click();
  await expect(them.page.getByRole('link', { name: them.callsign }).first()).toBeVisible();
  adminTool('organiser', 'remove', me.callsign, '--confirm', me.callsign);
});

test('US5: the dashboard is the first page and leads to an account that is waiting', async ({ browser }) => {
  const them = await joined(browser);
  const me = await joined(browser);
  adminTool('organiser', 'add', me.callsign);
  await them.page.evaluate(() => fetch('/api/v1/me/deletion-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
  await me.page.goto('/');
  await link(me.page).click();
  await expect(me.page.getByRole('heading', { name: 'Organiser dashboard' })).toBeVisible();
  await me.page.getByRole('region', { name: 'Deletion requests' }).getByRole('link', { name: them.callsign }).click();
  await expect(me.page.getByText(`${them.callsign} asked for their account to be deleted`)).toBeVisible();
  adminTool('organiser', 'remove', me.callsign, '--confirm', me.callsign);
});

test('US6: deleting an account leaves its callsign nowhere, and free to register again', async ({ browser }) => {
  const them = await joined(browser);
  const me = await organiserAt(browser, them.callsign);
  await me.page.getByRole('button', { name: 'Delete the account' }).click();
  await me.page.getByLabel(`Type ${them.callsign} to confirm`).fill(them.callsign);
  await me.page.getByLabel('Reason').fill('asked by phone');
  await me.page.getByLabel('Your own access key').fill(me.key);
  await me.page.getByRole('button', { name: `Delete ${them.callsign} for good` }).click();
  await expect(me.page.getByText('The account has been deleted.')).toBeFocused();
  for (const path of ['/organiser', '/organiser/accounts']) {
    await me.page.goto(path);
    await expect(me.page.getByRole('table').first()).toBeVisible();
    expect(await me.page.content()).not.toContain(them.callsign);
  }
  await joinOnly(them.page, them.callsign);
  await them.page.reload();
  await expect(them.page.getByRole('link', { name: them.callsign })).toBeVisible();
  adminTool('organiser', 'remove', me.callsign, '--confirm', me.callsign);
});
