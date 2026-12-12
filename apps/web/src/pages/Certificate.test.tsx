/** The certificate page (spec 016): its states, the verified note, the details list and a CSP-safe SVG. */
import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RULES } from '@war-machines/game-engine';
import type { CertificateResponse, GameDetail } from '@war-machines/shared';

vi.mock('../lib/app-state.js', () => ({
  useApp: () => ({ config: { clubName: 'Example Amateur Radio Club', clubLogoUrl: null }, principal: null }),
}));
vi.mock('../lib/router.js', () => ({
  Link: ({ to, children, ...rest }: { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ path: '/certificates/2026-11/G4ABC', search: new URLSearchParams(), navigate: () => {} }),
}));

const { default: CertificatePage } = await import('./Certificate.js');

function game(extra: Partial<GameDetail> = {}): GameDetail {
  return {
    id: '2026-11',
    name: 'November 2026',
    startsAt: '2026-11-01T00:00:00Z',
    endsAt: '2026-12-01T00:00:00Z',
    submissionClosesAt: '2026-12-04T00:00:00Z',
    state: 'completed',
    finalisedAt: '2026-12-04T00:05:00Z',
    fleetRevealed: false,
    playerCount: 24,
    sequence: 1,
    replacesGameId: null,
    replacedByGameId: null,
    endedEarly: false,
    rules: { ...DEFAULT_RULES },
    rulesHash: 'h',
    engineVersion: '1',
    fleetCommitment: 'c',
    committedAt: '2026-11-01T00:00:00Z',
    rulesChanges: [],
    ...extra,
  } as GameDetail;
}

const CERT: CertificateResponse = {
  number: 'WM-2611-K7Q4XM2D',
  path: '/certificates/2026-11/G4ABC',
  game: game(),
  callsign: 'G4ABC',
  rank: 3,
  operators: 24,
  tied: false,
  score: 23,
  hits: 38,
  uniqueShots: 112,
  machinesDestroyed: 4,
  fleetSize: 6,
  qsosToFinalScore: 87,
  consumedQsos: 120,
  achievements: ['first_destroyed'],
  medal: 'bronze',
  victory: false,
  fleetDestroyedTogether: null,
  clubAverage: 14.2,
  details: null,
  handicap: null,
};

function respond(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('certificate page', () => {
  it('shows a loading line, then the certificate with its verified note and details', async () => {
    respond(200, CERT);
    render(<CertificatePage id="2026-11" callsign="G4ABC" />);
    expect(screen.getByRole('status').textContent).toContain('Loading certificate');
    const note = await screen.findByRole('note');
    expect(note.textContent).toContain('Verified: this certificate matches the final standings of November 2026 on this site.');
    expect(note.textContent).toContain('WM-2611-K7Q4XM2D');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Certificate: G4ABC, November 2026');
    const svg = screen.getByRole('img');
    expect(svg.getAttribute('aria-labelledby')).toBe('certificate-heading');
    // The site's CSP forbids inline styles: the certificate must draw with attributes only.
    expect(svg.querySelector('style')).toBeNull();
    expect(svg.querySelector('[style]')).toBeNull();
    expect(svg.hasAttribute('style')).toBe(false);
    // The details are a table: one row per fact, its label as the row header.
    const table = screen.getByRole('table', { name: 'Certificate details' });
    const terms = [...table.querySelectorAll('th[scope="row"]')].map((d) => d.textContent);
    expect(terms).toContain('Callsign');
    expect(terms).toContain('Certificate number');
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download PNG' })).toBeTruthy();
    expect(screen.getAllByText(/no longer kept/).length).toBeGreaterThan(0);
  });

  it('explains that certificates wait for final results', async () => {
    respond(403, { error: { code: 'FORBIDDEN', message: 'Certificates are issued once the results are final.' } });
    render(<CertificatePage id="2026-11" callsign="G4ABC" />);
    expect((await screen.findByText(/Certificates are issued once the results are final/)).textContent).toContain('See November 2026');
  });

  it('says when there is no certificate for that callsign', async () => {
    respond(404, { error: { code: 'NOT_FOUND', message: 'No such player.' } });
    render(<CertificatePage id="2026-11" callsign="G0XYZ" />);
    expect((await screen.findByText(/There is no certificate for G0XYZ in November 2026/)).tagName).toBe('P');
  });

  it('asks a signed-out visitor to sign in when results are for members only', async () => {
    respond(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in.' } });
    render(<CertificatePage id="2026-11" callsign="G4ABC" />);
    const link = await screen.findByRole('link', { name: 'Sign in' });
    expect(link.getAttribute('href')).toBe(`/signin?next=${encodeURIComponent('/certificates/2026-11/G4ABC')}`);
  });

  it('offers print and copy, and says plainly when this browser cannot make the file', async () => {
    respond(200, CERT);
    render(<CertificatePage id="2026-11" callsign="G4ABC" />);
    await screen.findByRole('note');
    expect(screen.getByRole('button', { name: 'Print' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
    // jsdom has no canvas, so making the file fails: the message names the other format.
    const pdf = screen.getByRole('button', { name: 'Download PDF' });
    fireEvent.click(pdf);
    expect(pdf.textContent).toBe('Making PDF…');
    expect(pdf.getAttribute('aria-busy')).toBe('true');
    expect((pdf as HTMLButtonElement).disabled).toBe(true);
    const status = await screen.findByText('Could not make the PDF in this browser. Try again, or download the PNG.');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect((pdf as HTMLButtonElement).disabled).toBe(false);
    expect(pdf.textContent).toBe('Download PDF');
  });
});
