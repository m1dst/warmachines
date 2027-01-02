/** One account as an organiser sees it, and what can be done to it (spec 020, US2 to US7). */
import { cleanup, render, screen, within } from '@testing-library/react';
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
