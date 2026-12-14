/** Certificate layout (spec 016): content, honours, details, verification and fit. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '@war-machines/game-engine';
import type { CertificateResponse, GameDetail } from '@war-machines/shared';
import { expandModeChoice } from '@war-machines/shared';
import { PAGE, battleDates, layoutCertificate, optionLabels, textWidth, type El, type LayoutInput, type TextEl } from './layout.js';

function game(extra: Partial<GameDetail> = {}): GameDetail {
  return {
    id: '2026-11',
    name: 'November 2026',
    startsAt: '2026-11-01T00:00:00Z',
    endsAt: '2026-12-01T00:00:00Z',
    submissionClosesAt: '2026-12-04T00:00:00Z',
    state: 'completed',
    finalisedAt: '2026-12-04T00:05:00Z',
    fleetRevealed: true,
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

function cert(extra: Partial<CertificateResponse> = {}): CertificateResponse {
  const cols = DEFAULT_RULES.region.cols;
  const rows = DEFAULT_RULES.region.rows;
  return {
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
    achievements: ['first_destroyed', 'three_destroyed'],
    medal: 'bronze',
    victory: false,
    fleetDestroyedTogether: null,
    clubAverage: 14.2,
    handicap: null,
    details: {
      destroyed: [
        { type: 'tank', name: 'Tank', at: '2026-11-03T14:32:00Z' },
        { type: 'command', name: 'Command Vehicle', at: '2026-11-09T08:00:00Z' },
      ],
      bestShot: { at: '2026-11-03T14:32:00Z', machineName: 'Tank', square: 'JO31' },
      board: {
        cols,
        rows,
        cells: 'xo#.'.repeat(Math.ceil((cols * rows) / 4)).slice(0, cols * rows),
        unfound: [{ name: 'Radar', cells: [0, 1, 2] }],
        firstSquare: 'JN00',
        lastSquare: 'JO99',
      },
    },
    ...extra,
  };
}

const input = (c: CertificateResponse, extra: Partial<LayoutInput> = {}): LayoutInput => ({
  cert: c,
  clubName: 'Example Amateur Radio Club',
  hasLogo: false,
  origin: 'https://wm.example',
  producedAt: '2026-12-10T12:00:00Z',
  fleetCheck: { state: 'verified', committedAt: '2026-11-01T00:00:00Z' },
  ...extra,
});

const texts = (els: El[]) => els.filter((e): e is TextEl => e.k === 'text');
const allText = (els: El[]) => texts(els).map((t) => t.text);
const fact = (l: ReturnType<typeof layoutCertificate>, label: string) => l.facts.filter((f) => f.label === label).map((f) => f.value);

/** The horizontal extent a text element occupies once drawn (squeezed to its box when `fit`). */
function extent(t: TextEl): [number, number] {
  const w = t.fit ? t.box : textWidth(t.text, t.face, t.size, t.spacing ?? 0);
  return t.anchor === 'start' ? [t.x, t.x + w] : t.anchor === 'end' ? [t.x - w, t.x] : [t.x - w / 2, t.x + w / 2];
}

function expectInsidePage(els: El[]) {
  for (const t of texts(els)) {
    if (t.rotate) continue;
    const [a, b] = extent(t);
    expect(a, t.text).toBeGreaterThanOrEqual(0);
    expect(b, t.text).toBeLessThanOrEqual(PAGE.w);
    expect(t.y, t.text).toBeLessThanOrEqual(PAGE.h);
  }
}

describe('certificate layout: content (US1)', () => {
  it('shows callsign, battle, dates, board, placing and the four numbers', () => {
    const l = layoutCertificate(input(cert()));
    const all = allText(l.elements);
    expect(all).toContain('G4ABC');
    expect(all).toContain('CERTIFICATE OF SERVICE');
    expect(all.some((t) => t.includes('November 2026') && t.includes('1 Nov 2026 to 30 Nov 2026 UTC'))).toBe(true);
    expect(all.some((t) => t.includes(`${DEFAULT_RULES.region.name} board`) && t.includes('3rd of 24 operators'))).toBe(true);
    expect(all).toEqual(expect.arrayContaining(['23', '34%', '4 of 6', `87 of ${DEFAULT_RULES.qsoAllowance}`, 'club average 14.2', '38 hits from 112 shots']));
    expect(fact(l, 'Placing')).toEqual(['3rd of 24 operators']);
    expect(fact(l, 'Accuracy')).toEqual(['34% (38 hits from 112 shots)']);
  });

  it('uses all counting contacts when the final score was never reached, and 0% with no shots', () => {
    const l = layoutCertificate(input(cert({ qsosToFinalScore: null, consumedQsos: 5, hits: 0, uniqueShots: 0 })));
    expect(allText(l.elements)).toEqual(expect.arrayContaining(['0%', `5 of ${DEFAULT_RULES.qsoAllowance}`]));
  });

  it('says when a battle replaced another or ended early', () => {
    const repl = layoutCertificate(
      input(cert({ game: game({ replacesGameId: '2026-11', name: 'November 2026 (game 2)', startsAt: '2026-11-10T10:20:00Z' }) })),
    );
    expect(allText(repl.elements)).toContain('This battle replaced an earlier game on 10 Nov 2026 10:20 UTC.');
    const early = layoutCertificate(input(cert({ game: game({ endedEarly: true, endsAt: '2026-11-10T10:20:00Z' }) })));
    expect(allText(early.elements)).toContain('This battle ended early on 10 Nov 2026 10:20 UTC.');
  });

  it('fits long callsigns and battle names: every text stays on the page, squeezed when too wide', () => {
    const c = cert({ callsign: 'DL/G4ABCDEF/P', game: game({ name: 'December 2026 (game 2)', replacesGameId: '2026-12' }) });
    const l = layoutCertificate(input(c, { clubName: 'The Very Long Named Amateur Radio and Electronics Society of Somewhere' }));
    expectInsidePage(l.elements);
    const call = texts(l.elements).find((t) => t.text === 'DL/G4ABCDEF/P')!;
    expect(textWidth(call.text, call.face, call.size) > call.box ? call.fit : true).toBe(true);
  });

  it('battle dates: the exclusive end shows as the last day', () => {
    expect(battleDates('2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z')).toBe('1 Dec 2026 to 31 Dec 2026 UTC');
  });
});

describe('certificate layout: honours (US3)', () => {
  it('rank 1: gold medal and the VICTORY stamp', () => {
    const l = layoutCertificate(input(cert({ rank: 1, medal: 'gold', victory: true })));
    expect(fact(l, 'Medal')).toEqual(['Gold: 1st place']);
    expect(allText(l.elements)).toEqual(expect.arrayContaining(['GOLD', 'VICTORY']));
    expect(fact(l, 'Stamp')).toEqual(['VICTORY']);
  });

  it('a tie for second: silver, joint', () => {
    const l = layoutCertificate(input(cert({ rank: 2, tied: true, medal: 'silver' })));
    expect(fact(l, 'Medal')).toEqual(['Silver: Joint 2nd place']);
    expect(fact(l, 'Placing')).toEqual(['Joint 2nd of 24 operators']);
    expect(allText(l.elements)).not.toContain('VICTORY');
  });

  it('rank 3: bronze', () => {
    expect(fact(layoutCertificate(input(cert())), 'Medal')).toEqual(['Bronze: 3rd place']);
  });

  it('no medal and no badges: served with distinction', () => {
    const l = layoutCertificate(input(cert({ rank: 4, medal: null, achievements: [] })));
    expect(fact(l, 'Honours')).toEqual(['Served with distinction in November 2026']);
    expect(fact(l, 'Medal')).toEqual([]);
  });

  it('each badge earned is named, and fleet destroyed together has its date', () => {
    const l = layoutCertificate(
      input(
        cert({
          rank: 1,
          medal: 'gold',
          victory: true,
          achievements: ['first_destroyed', 'three_destroyed', 'fleet_destroyed'],
          fleetDestroyedTogether: { at: '2026-11-14T18:00:00Z' },
        }),
      ),
    );
    expect(fact(l, 'Badge')).toEqual(['First machine destroyed', 'Three machines destroyed', 'Entire fleet destroyed']);
    expect(fact(l, 'Honour')).toEqual(['Fleet destroyed together, 14 Nov 2026']);
    expectInsidePage(l.elements);
  });

  it('a medal, every badge and the board all stay on the paper, clear of its inner border', () => {
    const l = layoutCertificate(
      input(
        cert({
          rank: 1,
          medal: 'gold',
          victory: true,
          achievements: ['first_destroyed', 'three_destroyed', 'fleet_destroyed'],
          fleetDestroyedTogether: { at: '2026-11-14T18:00:00Z' },
        }),
      ),
    );
    // The paper's inner border is at y = 1622; the footer plate starts at 1670.
    const onPaper = texts(l.elements).filter((t) => t.y > 345 && t.y < 1670);
    for (const t of onPaper) expect(t.y, t.text).toBeLessThanOrEqual(1612);
  });
});

describe('certificate layout: details table', () => {
  it('gives every fact its own label, apart from badges and honours, which repeat one per row', () => {
    const l = layoutCertificate(input(cert({ achievements: ['first_destroyed', 'three_destroyed'] })));
    const labels = l.facts.map((f) => f.label).filter((x) => x !== 'Badge' && x !== 'Honour');
    expect(new Set(labels).size).toBe(labels.length);
    expect(fact(l, 'Machines destroyed (dates)')[0]).toMatch(/\(\d+ \w+ 2026\)/);
  });
});

describe('certificate layout: club logo', () => {
  it('a club logo becomes a seal in the "Issued by" panel, and its text stays clear of the verification column', () => {
    const none = layoutCertificate(input(cert()));
    expect(none.elements.some((e) => e.k === 'logo')).toBe(false);

    const l = layoutCertificate(input(cert(), { hasLogo: true }));
    const logos = l.elements.filter((e) => e.k === 'logo');
    expect(logos).toHaveLength(1);
    const logo = logos[0] as Extract<El, { k: 'logo' }>;
    expect(logo.y).toBeGreaterThan(1670); // in the footer plate
    expect(logo.y + logo.h).toBeLessThan(2010);
    const issued = texts(l.elements).filter((t) => t.y > 1670 && t.x < 1000);
    expect(issued.map((t) => t.text)).toContain('Example Amateur Radio Club');
    for (const t of issued) {
      const [a, b] = extent(t);
      expect(a, t.text).toBeGreaterThan(logo.x + logo.w);
      expect(b, t.text).toBeLessThan(1010); // the verification column starts here
    }
  });
});

describe('certificate layout: header', () => {
  it('names the club above the title, but not when the club is itself called War Machines', () => {
    expect(allText(layoutCertificate(input(cert())).elements)).toContain('EXAMPLE AMATEUR RADIO CLUB');
    const plain = allText(layoutCertificate(input(cert(), { clubName: 'War Machines' })).elements);
    expect(plain.filter((s) => s === 'WAR MACHINES')).toHaveLength(1);
  });
});

describe('certificate layout: battle details (US4)', () => {
  it('lists machines destroyed oldest first, the best shot and the playing options', () => {
    const l = layoutCertificate(input(cert()));
    expect(allText(l.elements)).toEqual(expect.arrayContaining(['Tank, 3 Nov 2026', 'Command Vehicle, 9 Nov 2026']));
    expect(fact(l, 'Best shot')).toEqual(['Destroyed the Tank, 3 Nov 2026 14:32 UTC in JO31']);
    expect(fact(l, 'Playing options')[0]).toContain(`${DEFAULT_RULES.qsoAllowance} QSOs`);
  });

  it('best shot without a machine, without a square, and with no hits', () => {
    const base = cert();
    const first = layoutCertificate(input(cert({ details: { ...base.details!, bestShot: { at: '2026-11-02T09:05:00Z' } } })));
    expect(fact(first, 'Best shot')).toEqual(['First hit, 2 Nov 2026 09:05 UTC']);
    const none = layoutCertificate(input(cert({ details: { ...base.details!, bestShot: null } })));
    expect(fact(none, 'Best shot')).toEqual(['No hits this battle']);
  });

  it('wraps many destroyed machines into two columns that stay in the page', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      type: 't',
      name: `Machine number ${i + 1}`,
      at: `2026-11-${String(i + 2).padStart(2, '0')}T10:00:00Z`,
    }));
    const l = layoutCertificate(input(cert({ details: { ...cert().details!, destroyed: many } })));
    expect(allText(l.elements).filter((t) => t.startsWith('Machine number'))).toHaveLength(8);
    expectInsidePage(l.elements);
  });

  it('names the options that differ from the defaults', () => {
    expect(
      optionLabels({ ...DEFAULT_RULES, hitMode: 'team', armour: 2, hideFleet: true, uploadWithinHours: 24, modes: ['FT8', 'FT4'], bands: ['20m'] }),
    ).toEqual([
      'Team game',
      'Armour 2',
      'Hidden fleet',
      'Upload within 24 hours',
      'FT8, FT4 only',
      '20m only',
      `${DEFAULT_RULES.qsoAllowance} QSOs`,
      ...(DEFAULT_RULES.locatorRequired ? ['Locator required'] : []),
    ]);
  });

  it('names a mode group month in words (spec 019)', () => {
    expect(optionLabels({ ...DEFAULT_RULES, ...expandModeChoice(['phone', 'FT8']) })).toContain('Phone and FT8 only');
    expect(optionLabels({ ...DEFAULT_RULES, modes: ['FT8', 'FT4'] })).toContain('FT8, FT4 only');
  });

  it('the board: one cell per square with distinct symbols, unfound machines outlined, and a text description', () => {
    const c = cert();
    const l = layoutCertificate(input(c));
    const dashed = l.elements.filter((e) => e.k === 'path' && e.dash);
    expect(dashed.length).toBeGreaterThanOrEqual(1);
    expect(fact(l, 'Final board')[0]).toMatch(/hit squares, .* misses, .* squares of destroyed machines; not destroyed: Radar \(JN00 to JO99\)/);
    expect(allText(l.elements)).toEqual(expect.arrayContaining(['miss', 'hit', 'destroyed', 'not destroyed']));
  });

  it('no board when the fleet was not revealed, and no details when they are no longer kept', () => {
    const hidden = layoutCertificate(input(cert({ details: { ...cert().details!, board: null } })));
    expect(fact(hidden, 'Final board')[0]).toContain('did not reveal');
    const gone = layoutCertificate(input(cert({ details: null })));
    expect(fact(gone, 'Battle details')[0]).toContain('no longer kept');
    expect(fact(gone, 'Best shot')).toEqual([]);
  });
});

describe('certificate layout: verification (US5)', () => {
  it('shows the number, the results date, the link and a QR code at least 25 mm square', () => {
    const l = layoutCertificate(input(cert()));
    expect(allText(l.elements)).toEqual(
      expect.arrayContaining(['Certificate WM-2611-K7Q4XM2D', 'Results final: 4 Dec 2026', 'https://wm.example/certificates/2026-11/G4ABC']),
    );
    const qr = l.elements.find((e) => e.k === 'qr');
    expect(qr && qr.k === 'qr' && qr.size).toBeGreaterThanOrEqual(250);
  });

  it('says how the fleet check went', () => {
    const v = layoutCertificate(input(cert()));
    expect(fact(v, 'Fleet check')).toEqual(['Fleet verified against the commitment published 1 Nov 2026']);
    const u = layoutCertificate(input(cert(), { fleetCheck: { state: 'unrevealed' } }));
    expect(fact(u, 'Fleet check')).toEqual(['Fleet not revealed by the organiser']);
    const f = layoutCertificate(input(cert(), { fleetCheck: { state: 'failed', reason: 'the commitment does not match' } }));
    expect(fact(f, 'Fleet check')).toEqual(['Fleet check: could not verify - the commitment does not match']);
  });
});

describe('certificate layout: fog handicap (spec 018)', () => {
  it('a line under the placing names the handicap, on every format (one layout), and nothing without one', () => {
    expect(allText(layoutCertificate(input(cert())).elements).join(' ')).not.toMatch(/handicap/);
    for (const [h, line] of [
      ['fog', 'Played under a fog handicap'],
      ['thick', 'Played under a thick fog handicap'],
    ] as const) {
      const l = layoutCertificate(input(cert({ handicap: h })));
      const t = texts(l.elements).find((e) => e.text === line);
      expect(t, line).toBeTruthy();
      expect(t!.y).toBeGreaterThan(345 + 518); // under the placing
      expect(t!.y).toBeLessThan(345 + 600); // above the stat plates
      expect(fact(l, 'Handicap')).toEqual([line]);
    }
    // With a battle note too, both share the line.
    const both = layoutCertificate(input(cert({ handicap: 'thick', game: { ...cert().game, endedEarly: true } })));
    expect(allText(both.elements).some((x) => x.startsWith('Played under a thick fog handicap. This battle ended early'))).toBe(true);
  });
});
