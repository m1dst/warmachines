import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startAnalytics } from '../lib/analytics.js';
import { RouterProvider } from '../lib/router.js';
import { Privacy } from './Privacy.js';

const BASE = {
  clubName: 'Example Amateur Radio Club',
  clubUrl: null,
  leaderboardVisibility: 'public',
  qsoRetentionMonths: 24,
  analyticsToken: null as string | null,
  turnstileSiteKey: null as string | null,
  liveActivityEnabled: false,
  privacyContact: null as string | null,
  privacyLegalBasis: null as string | null,
};
let config = BASE;
vi.mock('../lib/app-state.js', () => ({ useApp: () => ({ config }) }));

const show = (over: Partial<typeof BASE> = {}) => {
  config = { ...BASE, ...over };
  render(
    <RouterProvider>
      <Privacy />
    </RouterProvider>,
  );
  return document.body.textContent ?? '';
};
const beacons = () => document.querySelectorAll<HTMLScriptElement>('script[data-cf-beacon]');

afterEach(() => {
  cleanup();
  beacons().forEach((s) => s.remove());
});

describe('privacy page', () => {
  it('states visibility and retention from the club settings', () => {
    expect(show()).toMatch(/leaderboard are public.*about 24 months after.*record of actions is deleted after about 180 days/);
    cleanup();
    expect(show({ leaderboardVisibility: 'members', qsoRetentionMonths: 1 })).toMatch(/signed-in members only.*about 1 month after/);
  });

  it('says what organisers can see and do, what they cannot, and that it is recorded (spec 020)', () => {
    const text = show();
    expect(text).toMatch(/organisers are members who look after accounts.*last signed in.*results in finished months/);
    expect(text).toContain('They cannot see your access key or your individual contacts.');
    expect(text).toMatch(/suspend, restore or delete.*recorded with the organiser's name and a reason/);
    expect(text).toContain('Whoever runs this installation for the club can see everything stored.');
    expect(text).not.toContain('organisers can see everything stored');
  });

  it('mentions optional services only when they are in use', () => {
    expect(show()).not.toMatch(/Web Analytics|Turnstile|PSKReporter/);
    expect(document.body.textContent).toContain('show its results, keep accounts secure and keep the site working.');
    cleanup();
    const text = show({ analyticsToken: 'a'.repeat(32), turnstileSiteKey: 'x', liveActivityEnabled: true });
    expect(screen.getByRole('heading', { name: 'Visitor statistics' })).toBeTruthy();
    expect(text).toMatch(/Web Analytics.*Turnstile.*PSKReporter/);
    expect(text).toContain('keep accounts secure, keep the site working and understand how it is used.');
  });
});

describe('club wording', () => {
  it('shows the contact and legal basis only when set, linking the email address', () => {
    expect(show()).not.toMatch(/Legal basis|Privacy contact/);
    cleanup();
    const text = show({ privacyContact: 'The Secretary (club@example.org)', privacyLegalBasis: 'Our <b>legitimate</b> interests.' });
    expect(text).toContain('Privacy contact: The Secretary (club@example.org)');
    expect(text).toContain('Our <b>legitimate</b> interests.'); // plain text, never markup
    expect(screen.getByRole('link', { name: 'club@example.org' }).getAttribute('href')).toBe('mailto:club@example.org');
  });
});

describe('analytics', () => {
  it('loads nothing without a token', () => {
    startAnalytics(null);
    startAnalytics(undefined);
    expect(beacons()).toHaveLength(0);
  });

  it('loads the beacon once with the token', () => {
    startAnalytics('a'.repeat(32));
    startAnalytics('a'.repeat(32));
    expect(beacons()).toHaveLength(1);
    expect(beacons()[0]!.src).toBe('https://static.cloudflareinsights.com/beacon.min.js');
    expect(JSON.parse(beacons()[0]!.getAttribute('data-cf-beacon')!)).toEqual({ token: 'a'.repeat(32) });
  });
});
