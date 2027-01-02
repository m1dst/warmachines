/** Who sees the organiser area in the web app, and the Organisers page (spec 020, US1, R10). */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OrganiserList } from '@war-machines/shared';
import { App } from '../../App.js';
import { Refuse, UNKNOWN, open, player, serve } from './test-server.js';

const me = (extra = {}) => ({ authenticated: true, principal: player('M0ORG', extra) });
const LIST: OrganiserList = {
  organisers: [
    { id: 1, callsign: 'M0ORG', status: 'active', grantedAt: '2027-01-01T00:00:00Z', grantedBy: 'Command line', isSelf: true },
    { id: 2, callsign: 'M0TWO', status: 'active', grantedAt: '2027-01-02T00:00:00Z', grantedBy: 'M0ORG', isSelf: false },
  ],
  canStepDown: true,
};
const link = () => screen.queryByRole('link', { name: 'Organiser' });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the way in', () => {
  it('shows nothing of the area to a player, and asks the server nothing about it', async () => {
    const site = serve({ 'GET /auth/me': me() });
    open('/organiser');
    render(<App />);
    await screen.findByRole('heading', { name: 'Square not found' });
    expect(link()).toBeNull();
    expect(site.asked.filter((a) => a.path.startsWith('/organiser'))).toEqual([]);
  });

  it('shows a visitor the same', async () => {
    serve({});
    open('/organiser/organisers');
    render(<App />);
    await screen.findByRole('heading', { name: 'Square not found' });
  });

  it('opens for an organiser, with a link in the menu', async () => {
    serve({ 'GET /auth/me': me({ organiser: true }), 'GET /organiser/organisers': LIST });
    open('/organiser/organisers');
    render(<App />);
    await screen.findByRole('rowheader', { name: 'M0ORG (you)' });
    expect(link()!.getAttribute('href')).toBe('/organiser');
  });

  it('shows the link after signing in, without a reload, and keeps what it has when the re-read fails', async () => {
    const site = serve({ 'POST /auth/login': me() });
    open('/signin?next=/help');
    render(<App />);
    const signIn = async () => {
      fireEvent.change(await screen.findByLabelText('Callsign'), { target: { value: 'm0org' } });
      fireEvent.change(screen.getByLabelText('Access key'), { target: { value: 'WM-KEY' } });
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    };
    await screen.findByLabelText('Callsign');
    site.answers['GET /auth/me'] = me({ organiser: true });
    await signIn();
    await waitFor(() => expect(link()).not.toBeNull());
    cleanup();

    const failing = serve({ 'POST /auth/login': me() });
    open('/signin?next=/help');
    render(<App />);
    await screen.findByLabelText('Callsign');
    failing.answers['GET /auth/me'] = new Refuse(500, 'INTERNAL_ERROR', 'no');
    await signIn();
    await screen.findByRole('link', { name: 'M0ORG' });
    expect(link()).toBeNull();
  });

  it('asks an organiser whose session has ended to sign in, and closes when the role has gone', async () => {
    const site = serve({ 'GET /auth/me': me({ organiser: true }), 'GET /organiser/organisers': UNKNOWN });
    open('/organiser/organisers');
    site.answers['GET /organiser/organisers'] = () => {
      site.answers['GET /auth/me'] = { authenticated: false, principal: null };
      return UNKNOWN;
    };
    render(<App />);
    await screen.findByRole('heading', { name: 'Your session has ended' });
    expect(screen.getByRole('link', { name: 'Sign in again' }).getAttribute('href')).toBe('/signin?next=%2Forganiser%2Forganisers');
    cleanup();

    const gone = serve({ 'GET /auth/me': me({ organiser: true }) });
    gone.answers['GET /organiser/organisers'] = () => {
      gone.answers['GET /auth/me'] = me();
      return UNKNOWN;
    };
    render(<App />);
    await screen.findByRole('heading', { name: 'Square not found' });
    expect(link()).toBeNull();
  });
});

describe('Organisers page', () => {
  async function page(list = LIST) {
    const site = serve({ 'GET /auth/me': me({ organiser: true }), 'GET /organiser/organisers': list });
    open('/organiser/organisers');
    render(<App />);
    await screen.findByRole('rowheader', { name: 'M0ORG (you)' });
    return site;
  }

  it('adds one with the callsign, a reason and the organiser’s own key', async () => {
    const site = await page({ ...LIST, organisers: LIST.organisers.slice(0, 1), canStepDown: false });
    expect(screen.getByText(/You are the only active organiser/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Give up my role' })).toBeNull();
    site.answers['POST /organiser/organisers'] = LIST;
    fireEvent.click(screen.getByRole('button', { name: 'Add an organiser' }));
    const form = within(screen.getByRole('form', { name: 'Add an organiser' }));
    fireEvent.change(form.getByLabelText('Their callsign'), { target: { value: 'm0two' } });
    fireEvent.change(form.getByLabelText('Reason'), { target: { value: 'committee' } });
    fireEvent.change(form.getByLabelText('Your own access key'), { target: { value: 'WM-MINE' } });
    fireEvent.click(form.getByRole('button', { name: 'Add organiser' }));
    const done = await screen.findByText(/M0TWO is now an organiser/);
    await waitFor(() => expect(document.activeElement).toBe(done));
    expect(site.asked.at(-1)).toEqual({
      method: 'POST',
      path: '/organiser/organisers',
      body: { callsign: 'M0TWO', reason: 'committee', currentAccessKey: 'WM-MINE' },
    });
    expect(screen.getByRole('rowheader', { name: 'M0TWO' })).toBeTruthy();
  });

  it('removes one, and closes the area after giving up the role', async () => {
    const site = await page();
    site.answers['POST /organiser/organisers/2/remove'] = { organisers: LIST.organisers.slice(0, 1), canStepDown: false };
    fireEvent.click(screen.getByRole('button', { name: 'Remove M0TWO' }));
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'left the committee' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove M0TWO as organiser' }));
    await screen.findByText('M0TWO is no longer an organiser.');
    expect(screen.queryByRole('rowheader', { name: 'M0TWO' })).toBeNull();
    cleanup();

    const own = await page();
    own.answers['POST /organiser/organisers/1/remove'] = () => {
      own.answers['GET /auth/me'] = me();
      return { organisers: null };
    };
    fireEvent.click(screen.getByRole('button', { name: 'Give up my role' }));
    const form = within(screen.getByRole('form', { name: 'Give up my role' }));
    fireEvent.change(form.getByLabelText('Reason'), { target: { value: 'moving away' } });
    fireEvent.click(form.getByRole('button', { name: 'Give up my role' }));
    await waitFor(() => expect(link()).toBeNull());
    expect(window.location.pathname).toBe('/');
  });
});
