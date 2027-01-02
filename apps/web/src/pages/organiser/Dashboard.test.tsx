/** The organiser's first page (spec 020, US5). */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameDetail, OrganiserDashboard } from '@war-machines/shared';
import { App } from '../../App.js';
import { open, player, serve, useStorage } from './test-server.js';

let stored: Map<string, string>;
beforeEach(() => {
  stored = useStorage();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NONE = { count: 0, accounts: [] };
const GAME = {
  id: '2027-01',
  name: 'January 2027',
  state: 'active',
  startsAt: '2027-01-01T00:00:00Z',
  endsAt: '2027-02-01T00:00:00Z',
  submissionClosesAt: '2027-02-08T00:00:00Z',
  playerCount: 11,
  fog: 'fog',
  rules: { hitMode: 'team', qsoAllowance: 100, modes: ['FT8'] },
} as unknown as GameDetail;
const QUIET: OrganiserDashboard = {
  attention: { deletionRequests: NONE, noKey: NONE, claims: NONE },
  currentGame: { game: GAME, players: 11, contacts: 1840 },
  actions: [],
};
async function page(data: OrganiserDashboard) {
  const site = serve({ 'GET /auth/me': { authenticated: true, principal: player('M0ORG', { organiser: true }) }, 'GET /organiser/dashboard': data });
  open('/organiser');
  render(<App />);
  await screen.findByRole('heading', { name: 'Needs attention' });
  return site;
}

describe('Dashboard', () => {
  it('says so when nothing is waiting, and sums up the month', async () => {
    await page(QUIET);
    expect(screen.getByText('Nothing needs your attention.')).toBeTruthy();
    expect(screen.getByText('Running')).toBeTruthy();
    expect(screen.getByText('Fog, Team game, FT8 only, 100 QSOs')).toBeTruthy();
    expect(screen.getByText('11 players, 1,840 contacts counted')).toBeTruthy();
    expect(screen.getByText('No organiser actions in the last 180 days.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Forget it on this device' })).toBeNull();
  });

  it('lists what is waiting with links, and what organisers did', async () => {
    const at = '2027-01-01T10:00:00Z';
    await page({
      ...QUIET,
      attention: {
        deletionRequests: { count: 1, accounts: [{ id: 2, callsign: 'M0TWO', at, organiser: true }] },
        noKey: { count: 53, accounts: [{ id: 5, callsign: 'M0LDD', at }] },
        claims: { count: 1, accounts: [{ id: 9, callsign: 'M0CLM', at }] },
      },
      actions: [
        { at, by: 'M0TWO', action: 'player.suspended', account: { id: 9, callsign: 'M0CLM' }, gameId: null, reason: 'wrong claim' },
        { at, by: 'Command line', action: 'game.rebuild', account: null, gameId: '2026-12', reason: null },
        { at, by: 'Deleted player', action: 'other', account: { id: 4, callsign: null }, gameId: null, reason: null },
      ],
    });
    expect(screen.queryByText('Nothing needs your attention.')).toBeNull();
    const requests = within(screen.getByRole('region', { name: 'Deletion requests' }));
    expect(requests.getByRole('link', { name: 'M0TWO' }).getAttribute('href')).toBe('/organiser/accounts/2');
    expect(requests.getByText(/an organiser/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'No access key yet (53)' })).toBeTruthy();
    expect(screen.getByText('The first 1 are listed.')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Claimed in the last 14 days' })).getByRole('link', { name: 'M0CLM' })).toBeTruthy();
    const rows = within(screen.getByRole('region', { name: 'Recent organiser actions' }))
      .getAllByRole('row')
      .map((r) => r.textContent);
    expect(rows[1]).toContain('SuspendedM0CLMwrong claim');
    expect(rows[2]).toContain('December 2026No reason recorded');
    expect(rows[3]).toContain('Deleted playerOther change');
  });

  it('warns when this browser remembers the organiser’s key, and forgets it', async () => {
    const { rememberKey } = await import('../../lib/remembered-key.js');
    rememberKey('M0ORG', `WM-${'A'.repeat(26)}`);
    expect(stored.size).toBe(1);
    await page(QUIET);
    fireEvent.click(screen.getByRole('button', { name: 'Forget it on this device' }));
    expect(stored.size).toBe(0);
    expect(screen.getByText(/no longer on this device/)).toBeTruthy();
  });
});
