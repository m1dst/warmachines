/** Finding an account (spec 020, US2). */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OrganiserAccountList } from '@war-machines/shared';
import { App } from '../../App.js';
import { Refuse, account, open, player, serve } from './test-server.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const URL_OF = (q = '', status = '', label = '', page = 1) => `GET /organiser/accounts?q=${q}&status=${status}&label=${label}&page=${page}`;
const LIST: OrganiserAccountList = {
  page: 1,
  pageSize: 25,
  total: 27,
  accounts: [
    account({ id: 1, callsign: 'M0ORG', organiser: true }),
    account({ id: 3, callsign: 'M0LDD', noKey: true, lastSeenAt: null, handicap: 'thick', deletionRequestedAt: '2027-01-01T00:00:00Z' }),
    account({ id: 9, callsign: null, status: 'deleted' }),
  ],
};
async function page(answers = {}) {
  const site = serve({
    'GET /auth/me': { authenticated: true, principal: player('M0ORG', { organiser: true }) },
    [URL_OF()]: LIST,
    ...answers,
  });
  open('/organiser/accounts');
  render(<App />);
  await screen.findByText('27 accounts found, page 1 of 2.');
  return site;
}

describe('Accounts page', () => {
  it('lists accounts with their state in words', async () => {
    await page();
    const row = (name: string) => within(screen.getByRole('row', { name: new RegExp(name) }));
    expect(row('M0ORG').getByText('Organiser')).toBeTruthy();
    for (const label of ['No access key yet', 'Thick fog handicap', 'Deletion requested', 'Not recently']) expect(row('M0LDD').getByText(label)).toBeTruthy();
    expect(row('Deleted player').getByRole('link').getAttribute('href')).toBe('/organiser/accounts/9');
    expect(screen.getByText('27 accounts found, page 1 of 2.').getAttribute('role')).toBe('status');
  });

  it('searches once typing stops, filters, pages, and keeps the search out of the address', async () => {
    const one = { ...LIST, total: 1, accounts: [LIST.accounts[1]!] };
    const site = await page({
      [URL_OF('', '', '', 2)]: { ...LIST, page: 2 },
      [URL_OF('ldd')]: one,
      [URL_OF('ldd', 'active', 'no-key')]: one,
      [URL_OF('ldd', 'active')]: one,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('27 accounts found, page 2 of 2.');
    for (const value of ['l', 'ld', 'ldd']) fireEvent.change(screen.getByLabelText('Callsign or alias'), { target: { value } });
    await screen.findByText('1 account found.');
    expect(site.asked.filter((a) => a.path.includes('q=l')).map((a) => a.path)).toEqual([URL_OF('ldd').slice(4)]);
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'active' } });
    fireEvent.change(screen.getByLabelText('Show only'), { target: { value: 'no-key' } });
    await waitFor(() => expect(site.asked.at(-1)!.path).toBe(URL_OF('ldd', 'active', 'no-key').slice(4)));
    expect(window.location.pathname + window.location.search).toBe('/organiser/accounts');
  });

  it('says so when a search is refused or finds nothing', async () => {
    const site = await page({
      [URL_OF('%25')]: new Refuse(400, 'VALIDATION_FAILED', 'Search for up to 12 letters, digits and /.'),
      [URL_OF('ZZ')]: { ...LIST, total: 0, accounts: [] },
    });
    fireEvent.change(screen.getByLabelText('Callsign or alias'), { target: { value: '%' } });
    expect((await screen.findByRole('alert')).textContent).toContain('Search for up to 12');
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.change(screen.getByLabelText('Callsign or alias'), { target: { value: 'ZZ' } });
    await screen.findByText('0 accounts found.');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(site.asked.at(-1)!.path).toContain('q=ZZ');
  });
});
