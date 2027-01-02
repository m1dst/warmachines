/** One account as an organiser sees it, and what can be done to it (spec 020, US2 to US7). */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OrganiserAccount } from '@war-machines/shared';
import { App } from '../../App.js';
import { NOTHING_ALLOWED, Refuse, account, open, player, serve } from './test-server.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function page(extra: Partial<OrganiserAccount> = {}) {
  const site = serve({
    'GET /auth/me': { authenticated: true, principal: player('M0ORG', { organiser: true }) },
    'GET /organiser/accounts/7': account(extra),
  });
  open('/organiser/accounts/7');
  render(<App />);
  await screen.findByRole('heading', { level: 1, name: extra.callsign === null ? 'Deleted player (account 7)' : 'M0MEM' });
  return site;
}
/** The value beside a label in the details. */
const detail = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling!.textContent;

describe('account page', () => {
  it('shows the details, uploads, finished months and history', async () => {
    await page();
    expect(detail('Status')).toBe('Active');
    expect(detail('Contacts')).toBe('40 stored, 38 counted');
    expect(detail('Aliases')).toBe('GB0MEM');
    expect(detail('Signed-in devices')).toBe('2');
    expect(screen.getByText('November 2026: 3rd of 11, 14 points')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Uploads' })).getByText('41')).toBeTruthy();
    const history = within(screen.getByRole('region', { name: 'Organiser actions on this account' }));
    for (const text of ['M0TWO', 'Signed out everywhere', 'shared computer']) expect(history.getByText(text)).toBeTruthy();
  });

  it('explains what it means to have no access key yet', async () => {
    await page({ noKey: true, accessKeySince: null });
    expect(screen.getByText(/The next person to register this callsign gets this account/)).toBeTruthy();
  });

  it('gives a sentence instead of actions for your own, an organiser’s and a deleted account', async () => {
    const noActions = () => expect(screen.queryAllByRole('button', { name: /suspend|sign out|delete|recovery/i }).filter((b) => b.closest('main'))).toEqual([]);
    await page({ isSelf: true, organiser: true, allowed: { ...NOTHING_ALLOWED, removeOrganiser: true } });
    expect(screen.getByText('This is your own account. Another organiser or the command line can change it.')).toBeTruthy();
    noActions();
    cleanup();
    await page({ organiser: true, allowed: { ...NOTHING_ALLOWED, handicap: true, removeOrganiser: true } });
    expect(screen.getByText(/M0MEM is an organiser. Remove the role first/)).toBeTruthy();
    noActions();
    cleanup();
    await page({ callsign: null, status: 'deleted', allowed: NOTHING_ALLOWED });
    expect(screen.getByText('This account has been deleted. Nothing can be changed.')).toBeTruthy();
    noActions();
  });

  it('says when there is no such account', async () => {
    serve({
      'GET /auth/me': { authenticated: true, principal: player('M0ORG', { organiser: true }) },
      'GET /organiser/accounts/8': new Refuse(404, 'NOT_FOUND', 'No such account'),
    });
    open('/organiser/accounts/8');
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toContain('No such account');
  });
});

/** Opens an action's form, fills it in and sends it. */
async function act(button: string, submit: string, fields: Record<string, string> = {}) {
  fireEvent.click(screen.getByRole('button', { name: button }));
  const form = within(screen.getByRole('form'));
  for (const [label, value] of Object.entries({ Reason: 'a reason', ...fields })) fireEvent.change(form.getByLabelText(label), { target: { value } });
  const text = screen.getByRole('form').textContent;
  fireEvent.click(form.getByRole('button', { name: submit }));
  return text;
}
/** Waits until the message about what was done has the focus. */
async function announced(text: RegExp) {
  const message = await screen.findByText(text);
  await waitFor(() => expect(document.activeElement).toBe(message));
}

describe('actions', () => {
  it('issues a recovery code, shown once', async () => {
    const site = await page();
    const after = account({ recoveryCodeExpiresAt: '2027-01-05T10:00:00Z', signedInDevices: 0 });
    site.answers['POST /organiser/accounts/7/recovery-code'] = { account: after, recoveryCode: 'WM-CODE', expiresAt: '2027-01-05T10:00:00Z' };
    const said = await act('Issue a recovery code', 'Issue the code', { 'Your own access key': 'WM-MINE' });
    expect(said).toContain('signs M0MEM out everywhere');
    const dialog = await screen.findByRole('dialog');
    expect(site.asked.at(-1)!.body).toEqual({ reason: 'a reason', currentAccessKey: 'WM-MINE' });
    expect(detail('Signed-in devices')).toBe('0');
    fireEvent.click(within(dialog).getByLabelText('I have passed it on or saved it'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.textContent).not.toContain('WM-CODE');
    expect(screen.getByText(/Recovery code issued for M0MEM/)).toBeTruthy();
  });

  it('signs out, suspends and restores, saying first what will happen', async () => {
    const site = await page();
    site.answers['POST /organiser/accounts/7/sign-out'] = { account: account({ allowed: { ...account().allowed, signOut: false } }) };
    expect(await act('Sign out everywhere', 'Sign out M0MEM')).toContain('Their key still works');
    await announced(/M0MEM is signed out everywhere/);
    expect(screen.queryByRole('button', { name: 'Sign out everywhere' })).toBeNull();

    const suspended = account({ status: 'suspended', allowed: { ...NOTHING_ALLOWED, restore: true, handicap: true, delete: true } });
    site.answers['POST /organiser/accounts/7/suspend'] = { account: suspended };
    expect(await act('Suspend', 'Suspend M0MEM')).toContain('hides them from the live leaderboard');
    await announced(/M0MEM is suspended/);
    expect(detail('Status')).toBe('Suspended');

    site.answers['POST /organiser/accounts/7/restore'] = { account: account() };
    await act('Restore', 'Restore M0MEM');
    await announced(/^M0MEM can sign in again\.$/);
    expect(site.asked.at(-1)).toEqual({ method: 'POST', path: '/organiser/accounts/7/restore', body: { reason: 'a reason' } });
  });

  it('keeps the form and the reason when the site refuses', async () => {
    const site = await page();
    site.answers['POST /organiser/accounts/7/suspend'] = new Refuse(409, 'ORGANISER_REFUSED', 'The account is already like that. Nothing was changed.');
    await act('Suspend', 'Suspend M0MEM');
    expect((await screen.findByRole('alert')).textContent).toContain('Nothing was changed');
    expect(screen.getByLabelText<HTMLInputElement>('Reason').value).toBe('a reason');
  });

  it('deletes only with the callsign typed in, after saying what goes and what stays', async () => {
    const site = await page();
    const zone = within(screen.getByRole('region', { name: 'Delete this account' }));
    expect(zone.getByText('M0MEM has not asked for their account to be deleted.')).toBeTruthy();
    site.answers['POST /organiser/accounts/7/delete'] = {
      account: account({ callsign: null, status: 'deleted', aliases: [], history: [], allowed: NOTHING_ALLOWED }),
    };
    const fields = { 'Your own access key': 'WM-MINE', 'Type M0MEM to confirm': 'M0ME' };
    const said = await act('Delete the account', 'Delete M0MEM for good', fields);
    for (const text of [
      '40 contacts and 1 upload',
      '1 result in months that are not final',
      '1 final standing will stay',
      'cannot be undone',
      'register the callsign again',
    ])
      expect(said).toContain(text);
    expect((await screen.findByRole('alert')).textContent).toContain('Type M0MEM to confirm.');
    expect(site.asked.every((a) => a.method === 'GET')).toBe(true);
    fireEvent.change(screen.getByLabelText('Type M0MEM to confirm'), { target: { value: 'm0mem' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete M0MEM for good' }));
    await announced(/The account has been deleted/);
    expect(site.asked.at(-1)!.body).toEqual({ reason: 'a reason', confirm: 'm0mem', currentAccessKey: 'WM-MINE' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Deleted player (account 7)');
    expect(screen.queryByRole('region', { name: 'Delete this account' })).toBeNull();
  });

  it('says when the member asked to be deleted', async () => {
    await page({ deletionRequestedAt: '2027-01-01T08:00:00Z' });
    expect(screen.getByText('M0MEM asked for this on 2027-01-01 08:00 UTC.')).toBeTruthy();
  });

  it('changes the fog handicap, warning first when that shows hidden results', async () => {
    const site = await page({
      handicap: 'thick',
      handicapSetAt: '2027-01-01T00:00:00Z',
      handicapRemovalReveals: true,
      organiser: true,
      allowed: { ...NOTHING_ALLOWED, handicap: true },
    });
    const warning = /shows M0MEM.s results for this month to everyone straight away/;
    fireEvent.click(screen.getByRole('button', { name: 'Change the fog handicap' }));
    const select = screen.getByLabelText<HTMLSelectElement>('Fog handicap');
    expect(select.value).toBe('thick');
    expect(screen.queryByText(warning)).toBeNull();
    fireEvent.change(select, { target: { value: '' } });
    expect(screen.getByText(warning)).toBeTruthy();
    site.answers['POST /organiser/accounts/7/handicap'] = { account: account() };
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'season over' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save the handicap' }));
    await announced(/M0MEM has no fog handicap any more/);
    expect(site.asked.at(-1)!.body).toEqual({ reason: 'season over', handicap: null });
  });
});
