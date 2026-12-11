import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameDetail, LeaderboardResponse } from '@war-machines/shared';
import { gameMonthWindow } from '@war-machines/shared';
import { DEFAULT_RULES } from '@war-machines/game-engine';
import { Board, Legend, emptyCells } from './components/Board.js';
import { buildPreview, uploadResultText, type ParsedFile } from './features/upload/importer.js';
import { RulesChangedNotice, RulesSummary, describeRulesChange } from './components/Rules.js';
import { SquareActivityPanel } from './components/Activity.js';
import { forgetKey, isRemembered, loadRememberedKey, rememberKey } from './lib/remembered-key.js';
import { InfoTip } from './components/InfoTip.js';
import { OPTION_FOR_RULE, OPTION_NAMES, optionAnchor } from './pages/Options.js';
import { CeaseFire, MomentFrame, Stamp, VerifyMoment } from './components/Moments.js';
import { ammo, ammoMessage, countdown, notableOptions, useNow } from './lib/moments.js';
import { LeaderboardTable } from './pages/Game.js';

afterEach(cleanup);

describe('InfoTip', () => {
  it('describes its button for screen readers, opens on tap and closes on Escape or a tap elsewhere', () => {
    render(
      <p>
        Hits <InfoTip label="Hits">Shots that landed on a machine.</InfoTip>
        <button type="button">elsewhere</button>
      </p>,
    );
    const btn = screen.getByRole('button', { name: 'About Hits' });
    const tip = document.getElementById(btn.getAttribute('aria-describedby')!);
    expect(tip?.getAttribute('role')).toBe('tooltip');
    expect(tip?.textContent).toBe('Shots that landed on a machine.');
    const expanded = () => btn.getAttribute('aria-expanded');
    expect(expanded()).toBe('false');
    fireEvent.click(btn);
    expect(expanded()).toBe('true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(expanded()).toBe('false');
    fireEvent.click(btn);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'elsewhere' }));
    expect(expanded()).toBe('false');
  });

  it('floating tips show while the mouse is over the element they explain', () => {
    render(
      <table>
        <thead>
          <tr>
            <th>
              Shots
              <InfoTip label="Shots" floating>
                Different squares fired at.
              </InfoTip>
            </th>
          </tr>
        </thead>
      </table>,
    );
    const th = screen.getByRole('columnheader');
    const tip = th.querySelector('.infotip')!;
    expect(tip.classList.contains('infotip--shown')).toBe(false);
    fireEvent.mouseEnter(th);
    expect(tip.classList.contains('infotip--shown')).toBe(true);
    expect((th.querySelector('[role="tooltip"]') as HTMLElement).style.width).not.toBe('');
    fireEvent.mouseLeave(th);
    expect(tip.classList.contains('infotip--shown')).toBe(false);
  });
});

const game = (id: string): GameDetail => ({
  id,
  name: id,
  startsAt: `${id}-01T00:00:00Z`,
  endsAt: new Date(gameMonthWindow(id)!.end * 1000).toISOString(),
  submissionClosesAt: '',
  state: 'active',
  finalisedAt: null,
  fleetRevealed: false,
  playerCount: 0,
  sequence: 1,
  replacesGameId: null,
  replacedByGameId: null,
  endedEarly: false,
  rules: DEFAULT_RULES,
  rulesHash: 'x',
  engineVersion: '1.0.0',
  rulesChanges: [],
  fog: null,
  fleetCommitment: 'c',
  committedAt: `${id}-01T00:00:00Z`,
});

describe('Board', () => {
  it('renders 100 labelled, keyboard-navigable cells with non-colour state text', () => {
    const cells = emptyCells(DEFAULT_RULES);
    cells[21] = { ...cells[21]!, state: 'hit' };
    cells[44] = { ...cells[44]!, state: 'destroyed', machineType: 'tank', machineName: 'Tank' };
    render(<Board rules={DEFAULT_RULES} cells={cells} caption="Test board" initialGeo={false} />);
    const buttons = screen.getAllByRole('button', { name: /square/ });
    expect(buttons).toHaveLength(100);
    expect(screen.getByRole('button', { name: /^B3, square JO20: Hit/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^E5, square JN58: Destroyed, Tank/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^A1, square JO12: Not yet targeted, machines cannot deploy here/ })).toBeTruthy();
    // Roving tabindex: exactly one focusable cell.
    expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    const a1 = buttons[0]!;
    a1.focus();
    fireEvent.keyDown(a1, { key: 'ArrowRight' });
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^B1,/);
    fireEvent.click(document.activeElement!);
    expect(screen.getByText('JO22', { selector: '.mono' })).toBeTruthy();
  });
});

describe('fog board (spec 017)', () => {
  const fogged = { ...DEFAULT_RULES, fog: 'fog' as const, mask: null };
  const clearsAt = '2026-12-03T23:59:00Z';

  it('without a mask no square is blocked, so the live heatmap listens to every square', () => {
    const cells = emptyCells(fogged);
    expect(cells).toHaveLength(100);
    expect(cells.every((c) => !c.blocked)).toBe(true);
  });

  it('a fogged board loads no map, shows no blocked squares and says what is hidden', async () => {
    const plain = render(<Board rules={DEFAULT_RULES} cells={emptyCells(DEFAULT_RULES)} caption="Clear" />);
    expect(await plain.findByText('Map layer')).toBeTruthy();
    cleanup();

    const cells = emptyCells(fogged);
    cells[0] = { ...cells[0]!, state: 'miss', shotBy: 'DL1AA', shotAt: '2026-11-02T12:00:00Z' };
    const { container } = render(<Board rules={fogged} cells={cells} caption="Foggy" fog={{ mode: 'fog', clearsAt }} />);
    await act(async () => {});
    expect(screen.queryByText('Map layer')).toBeNull();
    expect(container.querySelector('.map-land')).toBeNull();
    expect(container.querySelector('.cell--blocked')).toBeNull();
    expect(container.querySelector('.board--fog')).not.toBeNull();
    const layers = [...container.querySelectorAll('.fog')];
    expect(layers).toHaveLength(2);
    expect(layers.every((l) => l.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(screen.getByText('Fog: the map and the deployable squares are hidden until the results are final on 3 Dec.')).toBeTruthy();
    expect(screen.queryByText(/machines cannot deploy here/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^A1, square JO12: Miss/ }));
    expect(screen.queryByText('Deployment')).toBeNull();
  });

  it('the fogged legend has no blocked squares', () => {
    render(<Legend fog="fog" />);
    expect(screen.queryByText('Blocked (sea)')).toBeNull();
    cleanup();
    render(<Legend />);
    expect(screen.getByText('Blocked (sea)')).toBeTruthy();
  });
});

describe('thick fog (spec 017, US2)', () => {
  const thick = { ...DEFAULT_RULES, fog: 'thick' as const, mask: null };
  const clearsAt = '2026-12-03T23:59:00Z';

  it('fired squares have their own symbol and name, and the legend explains them', () => {
    const cells = emptyCells(thick);
    cells[21] = { ...cells[21]!, state: 'fired', shotBy: 'DL1AA', shotAt: '2026-11-02T12:00:00Z' };
    const { container } = render(<Board rules={thick} cells={cells} caption="Thick" fog={{ mode: 'thick', clearsAt }} />);
    expect(screen.getByRole('button', { name: /^B3, square JO20: Fired, shot by contact with DL1AA/ })).toBeTruthy();
    expect(container.querySelector('.cell--fired .sym--fired')).not.toBeNull();
    expect(container.querySelectorAll('.fog')).toHaveLength(3);
    expect(container.querySelector('.board--thick-fog')).not.toBeNull();
    expect(screen.getByText('Thick fog: the map, the deployable squares and all results are hidden until the results are final on 3 Dec.')).toBeTruthy();
    cleanup();
    render(<Legend fog="thick" />);
    expect(screen.getByText('Fired - result hidden until the fog clears')).toBeTruthy();
    expect(screen.queryByText('Hit')).toBeNull();
    expect(screen.queryByText('Miss')).toBeNull();
    expect(screen.queryByText('Destroyed machine')).toBeNull();
  });

  it('the out-of-ammunition message names no score in thick fog', () => {
    expect(ammoMessage(ammo(250, 250, null), null)).toBe(
      'Your 250 contacts are used up. Your board is locked in; the fog hides how you did until the results are final.',
    );
  });

  it('the fogged leaderboard lists callsigns and shots fired, with no rank or score', () => {
    const lb: LeaderboardResponse = {
      game: game('2026-11'),
      provisional: true,
      fogged: true,
      generatedAt: '2026-11-15T12:00:00Z',
      boardsAvailable: false,
      entries: [
        {
          rank: null,
          callsign: 'G4AAA',
          score: null,
          uniqueShots: null,
          hits: null,
          machinesDestroyed: null,
          consumedQsos: 12,
          shotsFired: 9,
          qsosToFinalScore: null,
          lastScoringAt: null,
          achievements: [],
        },
      ],
    };
    render(<LeaderboardTable lb={lb} fogClearsAt={clearsAt} />);
    const headers = screen.getAllByRole('columnheader').map((h) => h.firstChild?.textContent);
    expect(headers).toEqual(['Callsign', 'Shots fired', 'Contacts used']);
    expect(screen.getByText('Thick fog: scores and ranks are hidden until the results are final on 3 Dec.')).toBeTruthy();
    expect(screen.getByRole('rowheader').textContent).toBe('G4AAA');
    expect(screen.getAllByRole('cell').map((c) => c.textContent)).toEqual(['9', '12']);
  });

  it('the upload result says shots were fired into the fog', () => {
    expect(
      uploadResultText({ gameId: '2026-11', score: null, hits: null, machinesDestroyed: null, uniqueShots: null, consumedQsos: 12, onBoardContacts: 9 }),
    ).toBe('2026-11: 9 shots fired into the fog. Results are revealed when the month is finalised.');
    expect(uploadResultText({ gameId: '2026-11', score: 7, hits: 2, machinesDestroyed: 1, uniqueShots: 5, consumedQsos: 12, onBoardContacts: 9 })).toBe(
      '2026-11: 7 points · 2 hits · 1 destroyed · 5 squares · 12 QSOs used',
    );
  });
});

describe('fog clearing (spec 017, US3)', () => {
  const cleared = { ...DEFAULT_RULES, fog: 'thick' as const };
  const motion = (reduce: boolean) =>
    Object.defineProperty(globalThis, 'matchMedia', {
      configurable: true,
      value: (q: string) => ({ matches: reduce && q.includes('reduce'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
  // Node's own experimental localStorage hides jsdom's here, so provide a simple in-memory one.
  const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
  beforeEach(() => {
    const data = new Map<string, string>();
    const mem = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, String(v)), clear: () => data.clear() };
    Object.defineProperty(window, 'localStorage', { value: mem, configurable: true });
  });
  afterEach(() => {
    delete (globalThis as { matchMedia?: unknown }).matchMedia;
    if (original) Object.defineProperty(window, 'localStorage', original);
    else delete (window as { localStorage?: unknown }).localStorage;
  });

  it('the fog lifts once per browser, then the replay starts after it', () => {
    motion(false);
    const cells = emptyCells(cleared);
    const fresh = new Map([[21, { kind: 'hit' as const, delay: 300 }]]);
    const first = render(<Board rules={cleared} cells={cells} caption="Cleared" fresh={fresh} fogLift={{ mode: 'thick', gameId: '2026-11' }} />);
    expect(first.container.querySelector('.board--fog-clearing')).not.toBeNull();
    expect(first.container.querySelectorAll('.fog')).toHaveLength(3);
    expect(screen.getByText('The fog has cleared. Here is what really happened.')).toBeTruthy();
    expect((first.container.querySelector('.cell--fresh') as HTMLElement).style.getPropertyValue('--fresh-delay')).toBe('1800ms');
    expect(localStorage.getItem('wm.fogCleared.2026-11')).toBe('1');
    cleanup();
    const again = render(<Board rules={cleared} cells={cells} caption="Cleared" fresh={fresh} fogLift={{ mode: 'thick', gameId: '2026-11' }} />);
    expect(again.container.querySelector('.board--fog-clearing')).toBeNull();
    expect(again.container.querySelector('.fog')).toBeNull();
    expect(screen.queryByText(/The fog has cleared/)).toBeNull();
    expect((again.container.querySelector('.cell--fresh') as HTMLElement).style.getPropertyValue('--fresh-delay')).toBe('300ms');
  });

  it('with reduced motion there is no lift, only the line', () => {
    motion(true);
    const { container } = render(
      <Board rules={{ ...DEFAULT_RULES, fog: 'fog' }} cells={emptyCells(DEFAULT_RULES)} caption="Cleared" fogLift={{ mode: 'fog', gameId: '2026-10' }} />,
    );
    expect(container.querySelector('.board--fog-clearing')).toBeNull();
    expect(container.querySelector('.fog')).toBeNull();
    expect(screen.getByText('The fog has cleared. Here is what you hit.')).toBeTruthy();
  });
});

describe('what counts', () => {
  it('summarises a month from its own rules', () => {
    render(<RulesSummary game={{ ...game('2026-12'), name: 'December 2026', rules: { ...DEFAULT_RULES, modes: ['FT8', 'FT4'] } }} />);
    const box = screen.getByRole('region', { name: 'What counts in December 2026' });
    expect(box.textContent).toContain('FT8 and FT4 only');
    expect(box.textContent).toContain('Your earliest 250 QSOs');
    expect(box.textContent).toContain('use no allowance');
  });

  it('shows the fog while it is in force and says it was there once cleared (spec 017)', () => {
    const fogged = { ...DEFAULT_RULES, fog: 'thick' as const, mask: null };
    render(<RulesSummary game={{ ...game('2026-12'), name: 'December 2026', rules: fogged }} />);
    expect(screen.getByRole('region').textContent).toContain(
      'Thick fog: the map, the deployable squares and all results are hidden until the results are final',
    );
    cleanup();
    render(<RulesSummary game={{ ...game('2026-12'), name: 'December 2026', rules: { ...DEFAULT_RULES, fog: 'fog' as const, mask: null } }} />);
    expect(screen.getByRole('region').textContent).toContain('Fog: the map and the deployable squares are hidden until the results are final');
    cleanup();
    render(<RulesSummary game={{ ...game('2026-11'), name: 'November 2026', state: 'completed', rules: { ...DEFAULT_RULES, fog: 'thick' as const } }} />);
    expect(screen.getByRole('region').textContent).toContain('This month was played in thick fog');
    cleanup();
    render(<RulesSummary game={{ ...game('2026-12'), name: 'December 2026', rules: DEFAULT_RULES }} />);
    expect(screen.getByRole('region').textContent).not.toMatch(/fog/i);
  });

  it("counts a replacement game's allowance from its own start", () => {
    render(
      <RulesSummary
        game={{ ...game('2026-12'), name: 'December 2026 (game 2)', startsAt: '2026-12-10T10:20:22Z', replacesGameId: '2026-12', rules: DEFAULT_RULES }}
      />,
    );
    const box = screen.getByRole('region', { name: 'What counts in December 2026 (game 2)' });
    expect(box.textContent).toContain('Your earliest 250 QSOs from 2026-12-10 10:20 UTC, when this game started');
    expect(box.textContent).not.toContain('of the month');
  });

  it('describes older snapshots as FT8 only, with locators using allowance', () => {
    const { modes: _m, locatorRequired: _l, ...legacy } = DEFAULT_RULES;
    render(<RulesSummary game={{ ...game('2026-11'), rules: legacy }} />);
    expect(screen.getByRole('region').textContent).toMatch(/FT8 only.*use allowance but never fire a shot/s);
  });

  it('announces rule changes and asks for a re-upload while the month is open', () => {
    const changed = {
      ...game('2026-11'),
      name: 'November 2026',
      rulesChanges: [
        { at: '2026-11-27T08:00:00Z', rule: 'modes' as const, from: null, to: 'all' as const },
        { at: '2026-11-27T09:00:00Z', rule: 'locatorRequired' as const, from: null, to: true },
      ],
    };
    render(<RulesChangedNotice game={changed} />);
    const note = screen.getByRole('note', { name: 'Rule changes for November 2026' });
    expect(note.textContent).toContain('2026-11-27: Modes changed from FT8 only to any mode.');
    expect(note.textContent).toContain('no longer use allowance');
    expect(note.textContent).toContain('Upload your log again');
    cleanup();
    render(<RulesChangedNotice game={{ ...changed, state: 'completed' }} />);
    expect(screen.getByRole('note').textContent).not.toContain('Upload your log again');
    cleanup();
    const { container } = render(<RulesChangedNotice game={game('2026-11')} />);
    expect(container.textContent).toBe('');
  });

  it('says contacts were removed, not "upload again", when modes are narrowed', () => {
    render(<RulesChangedNotice game={{ ...game('2026-11'), rulesChanges: [{ at: '2026-11-27T08:00:00Z', rule: 'modes', from: 'all', to: ['FT8'] }] }} />);
    const text = screen.getByRole('note').textContent ?? '';
    expect(text).toContain('Contacts in modes that no longer count were removed.');
    expect(text).not.toContain('Upload your log again');
  });

  it('describes restricted mode changes without changing mode names', () => {
    expect(describeRulesChange({ at: '', rule: 'modes', from: 'all', to: ['FT8', 'FT4'] })).toBe('Modes changed from any mode to FT8 and FT4 only.');
  });
});

describe('import preview', () => {
  it('applies mode, station, open-month and earliest-N rules locally', () => {
    const rec = (call: string, date: string, time: string, extra: Record<string, string> = {}) => ({ call, date, time, mode: 'FT8', band: '20m', ...extra });
    const parsed: ParsedFile = {
      name: 'x.adi',
      bytes: 1,
      errors: [],
      errorCount: 0,
      headerText: '',
      records: [
        rec('DL1AA', '20261102', '1000', { grid: 'JO31' }),
        rec('DL1AB', '20261102', '1001', { grid: 'JO31' }),
        rec('DL1AC', '20261103', '1000', { mode: 'FT4' }),
        rec('DL1AD', '20261005', '1000', { grid: 'JN58' }),
        rec('DL1AE', '20261104', '1000', { grid: 'FN31', station: 'G0OTHER' }),
        rec('DL1AF', '20261104', '1100', { grid: 'JN58' }),
      ],
    };
    const p = buildPreview(parsed, { callsign: 'M0TST', aliases: [] }, [game('2026-11')]);
    // Default rules: every mode counts, but the FT4 contact has no locator, so it is ignored (no
    // allowance); it is still sent so the 'missing locator' counter can report it.
    expect(p).toMatchObject({ totalRecords: 6, wrongModeRecords: 0, acceptedInOpenGames: 4, outsideOpenGames: 1 });
    expect(p.rejected).toEqual({ STATION_MISMATCH: 1 });
    expect(p.games[0]).toMatchObject({ eligible: 3, ignoredNoLocator: 1, toSend: 4, shots: 2, onBoard: 3 });
    expect(p.records.map((r) => r.call)).toEqual(['DL1AA', 'DL1AB', 'DL1AF', 'DL1AC']);
    // A game restricted to FT8 drops the FT4 contact before the allowance cap.
    const ft8Only = buildPreview(parsed, { callsign: 'M0TST', aliases: [] }, [{ ...game('2026-11'), rules: { ...DEFAULT_RULES, modes: ['FT8'] } }]);
    expect(ft8Only).toMatchObject({ wrongModeRecords: 1, acceptedInOpenGames: 3 });
    expect(ft8Only.rejected).toEqual({ MODE_NOT_ALLOWED: 1, STATION_MISMATCH: 1 });
    expect(ft8Only.records.map((r) => r.call)).toEqual(['DL1AA', 'DL1AB', 'DL1AF']);
    // A 40m-only month: every 20m contact is dropped before the cap.
    const fortyOnly = buildPreview(parsed, { callsign: 'M0TST', aliases: [] }, [{ ...game('2026-11'), rules: { ...DEFAULT_RULES, bands: ['40m'] } }]);
    expect(fortyOnly).toMatchObject({ acceptedInOpenGames: 0, wrongModeRecords: 4 });
    expect(fortyOnly.rejected).toEqual({ BAND_NOT_ALLOWED: 4, STATION_MISMATCH: 1 });
    const capped = buildPreview(parsed, { callsign: 'M0TST', aliases: [] }, [{ ...game('2026-11'), rules: { ...DEFAULT_RULES, qsoAllowance: 2 } }]);
    // The cap applies to contacts that can count; the one without a locator never takes a slot.
    expect(capped.records.map((r) => r.call)).toEqual(['DL1AA', 'DL1AB', 'DL1AC']);
    const legacy = buildPreview(parsed, { callsign: 'M0TST', aliases: [] }, [
      { ...game('2026-11'), rules: { ...DEFAULT_RULES, qsoAllowance: 2, locatorRequired: false } },
    ]);
    expect(legacy.records.map((r) => r.call)).toEqual(['DL1AA', 'DL1AB']);
    // Upload deadline (24 h), "now" 2026-11-04 12:00 UTC: old contacts no longer fill the cap. The
    // earliest are still sent (for corrections) and so is the recent DL1AF, which can still count.
    const deadline = buildPreview(
      parsed,
      { callsign: 'M0TST', aliases: [] },
      [{ ...game('2026-11'), rules: { ...DEFAULT_RULES, qsoAllowance: 2, uploadWithinHours: 24 } }],
      Date.UTC(2026, 10, 4, 12) / 1000,
    );
    expect(deadline.records.map((r) => r.call)).toEqual(['DL1AA', 'DL1AB', 'DL1AF', 'DL1AC']);
    expect(deadline.games[0]!.pastDeadline).toBe(3);
    expect(p.games[0]!.beforeGameStart).toBe(0);
  });

  // Spec 015: a game that replaced another on 3 Nov at 12:00 counts only contacts from then on.
  it('keeps only contacts inside the window of a replacement game and counts those before it started', () => {
    const rec = (call: string, date: string, time: string) => ({ call, date, time, mode: 'FT8', band: '20m', grid: 'JO31' });
    const parsed: ParsedFile = {
      name: 'x.adi',
      bytes: 1,
      errors: [],
      errorCount: 0,
      headerText: '',
      records: [rec('DL1AA', '20261102', '1000'), rec('DL1AB', '20261103', '1159'), rec('DL1AC', '20261103', '1200'), rec('DL1AD', '20261120', '0800')],
    };
    const replacement = { ...game('2026-11b'), startsAt: '2026-11-03T12:00:00Z', endsAt: '2026-12-01T00:00:00.000Z' };
    const p = buildPreview(parsed, { callsign: 'M0TST', aliases: [] }, [replacement]);
    expect(p).toMatchObject({ acceptedInOpenGames: 2, outsideOpenGames: 2 });
    expect(p.games[0]).toMatchObject({ gameId: '2026-11b', eligible: 2, toSend: 2, beforeGameStart: 2 });
    expect(p.records.map((r) => r.call)).toEqual(['DL1AC', 'DL1AD']);
  });
});

describe('remembered access key', () => {
  // Node's own experimental localStorage hides jsdom's here, so provide a simple in-memory one.
  const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
  beforeEach(() => {
    const data = new Map<string, string>();
    const mem = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, String(v)),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
    };
    Object.defineProperty(window, 'localStorage', { value: mem, configurable: true });
  });
  afterEach(() => {
    if (original) Object.defineProperty(window, 'localStorage', original);
    else delete (window as { localStorage?: unknown }).localStorage;
  });

  it('degrades safely when browser storage is unavailable', () => {
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new Error('blocked');
      },
      configurable: true,
    });
    expect(rememberKey('M0ABC', 'WM-ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-23')).toBe(false);
    expect(loadRememberedKey()).toBeNull();
    expect(() => forgetKey()).not.toThrow();
  });

  it('stores, reads and forgets a key, keyed to the normalised callsign', () => {
    expect(loadRememberedKey()).toBeNull();
    expect(rememberKey('m0abc', 'WM-ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-23')).toBe(true);
    expect(loadRememberedKey()).toEqual({ callsign: 'M0ABC', accessKey: 'WM-ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-23' });
    expect(isRemembered('M0ABC')).toBe(true);
    expect(isRemembered('G4XYZ')).toBe(false);
    forgetKey();
    expect(loadRememberedKey()).toBeNull();
  });

  it('ignores malformed stored values', () => {
    window.localStorage.setItem('wm.rememberedKey.v1', '{not json');
    expect(loadRememberedKey()).toBeNull();
    window.localStorage.setItem('wm.rememberedKey.v1', JSON.stringify({ callsign: 'M0ABC', accessKey: 'not-a-key' }));
    expect(loadRememberedKey()).toBeNull();
  });
});

describe('square activity panel', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("points to PSKReporter's live map for the square when activity is unavailable here", async () => {
    const body = {
      square: 'JO31',
      available: false,
      reason: 'PSKReporter returned HTTP 429',
      stale: false,
      fetchedAt: null,
      windowMinutes: 60,
      source: 'PSKReporter',
      stations: 0,
      recent: [],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })),
    );
    render(
      <dl>
        <SquareActivityPanel square="JO31" />
      </dl>,
    );
    const link = await screen.findByRole('link', { name: "See who is on the air from JO31 on PSKReporter's live map" });
    expect(link.getAttribute('href')).toBe('https://pskreporter.info/pskmap.html?preset&callsign=JO31&what=grid&txrx=tx&timerange=900');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(screen.getByText(/HTTP 429/)).toBeTruthy();
  });
});

describe('shared-hits board', () => {
  it('labels a square hit by another player with their callsign and shows the legend entry', () => {
    const rules = { ...DEFAULT_RULES, hitMode: 'shared' as const };
    const cells = emptyCells(rules).map((c) => (c.index === 21 ? { ...c, state: 'hit' as const, claimedBy: 'G4ABC', claimedAt: '2026-11-03T09:00:00Z' } : c));
    render(<Board rules={rules} cells={cells} caption="Shared" />);
    expect(screen.getByRole('button', { name: /hit by G4ABC/ }).className).toContain('cell--claimed');
    cleanup();
    render(<Legend shared />);
    expect(screen.getByText('Hit by another player')).toBeTruthy();
  });
});

describe('Game options page', () => {
  it('explains every playing option the rules can carry', () => {
    // OPTION_FOR_RULE is typed against every GameRules field, so a new rule cannot be added without
    // an entry; this checks each entry points at a row that exists on the page.
    for (const [field, row] of Object.entries(OPTION_FOR_RULE)) {
      if (row !== null) expect(OPTION_NAMES, `rules field "${field}"`).toContain(row);
    }
    for (const field of Object.keys(DEFAULT_RULES)) expect(OPTION_FOR_RULE).toHaveProperty(field);
    expect(OPTION_FOR_RULE.fog).toBe('Fog');
  });

  it('shows damage and armour in the board legend', () => {
    render(<Legend armour={3} />);
    expect(screen.getByText('Damaged: needs 3 hits')).toBeTruthy();
  });
});

describe('end-of-game moment frame', () => {
  const frame = (phase: 'waiting' | 'playing' | 'rest', reducedMotion = false, onSkip = vi.fn(), onReplay = vi.fn()) =>
    render(
      <>
        <MomentFrame
          phase={phase}
          label="Fleet destroyed"
          text="All targets destroyed at 14 Dec 18:42 UTC."
          reducedMotion={reducedMotion}
          onSkip={onSkip}
          onReplay={onReplay}
        >
          <Stamp text="ALL TARGETS DESTROYED" />
        </MomentFrame>
        <button type="button">elsewhere</button>
      </>,
    );

  it('renders nothing while waiting its turn', () => {
    frame('waiting');
    expect(screen.queryByRole('region', { name: 'Fleet destroyed' })).toBeNull();
  });

  it('while playing: text in a status region, a Skip button, the rest of the page usable', () => {
    const onSkip = vi.fn();
    frame('playing', false, onSkip);
    expect(screen.getByRole('status').textContent).toBe('All targets destroyed at 14 Dec 18:42 UTC.');
    expect(screen.queryByRole('button', { name: 'Show again' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onSkip).toHaveBeenCalledOnce();
    // Nothing covers or disables the page.
    expect((screen.getByRole('button', { name: 'elsewhere' }) as HTMLButtonElement).disabled).toBe(false);
    // The stamp is visual only.
    expect(document.querySelector('.stamp')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('at rest: Show again, which is hidden with reduced motion', () => {
    const onReplay = vi.fn();
    frame('rest', false, vi.fn(), onReplay);
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show again' }));
    expect(onReplay).toHaveBeenCalledOnce();
    cleanup();
    frame('rest', true);
    expect(screen.queryByRole('button', { name: 'Show again' })).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('All targets destroyed');
  });
});

describe('board overlays', () => {
  it('draws outlines, dimming and a stamp without changing any square description', () => {
    const cells = emptyCells(DEFAULT_RULES);
    const plain = render(<Board rules={DEFAULT_RULES} cells={cells} caption="Plain" initialGeo={false} />);
    const labels = [...plain.container.querySelectorAll('.cell')].map((b) => b.getAttribute('aria-label'));
    cleanup();
    const { container } = render(
      <Board
        rules={DEFAULT_RULES}
        cells={cells}
        caption="Plain"
        initialGeo={false}
        outlines={[{ ordinal: 0, cells: [21, 22, 23], delay: 0 }]}
        dimUnplayed
        stamp={<Stamp text="ALL TARGETS DESTROYED" />}
      />,
    );
    expect(container.querySelector('.board--dim')).not.toBeNull();
    const rect = container.querySelector('.board__outline')!;
    expect(Number(rect.getAttribute('width'))).toBeCloseTo(3 - 0.12);
    expect(Number(rect.getAttribute('height'))).toBeCloseTo(1 - 0.12);
    expect(container.querySelector('.board__outlines')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('.board__stamp')?.getAttribute('aria-hidden')).toBe('true');
    expect([...container.querySelectorAll('.cell')].map((b) => b.getAttribute('aria-label'))).toEqual(labels);
  });
});

describe('cease fire clock', () => {
  const closes = '2027-01-03T23:59:00Z';
  function Clock() {
    const now = useNow(60_000);
    return <CeaseFire month="December" closesAt={closes} left={countdown(closes, now)} nudgeText="Your last upload was on 29 Dec." />;
  }
  let hidden = false;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-03T23:56:30Z'));
    hidden = false;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  });
  afterEach(() => {
    vi.useRealTimers();
    delete (document as { visibilityState?: unknown }).visibilityState;
  });

  it('ticks every minute, stops while the page is hidden, and says uploads have closed at zero', () => {
    render(<Clock />);
    expect(screen.getByText('2 minutes')).toBeTruthy();
    expect(screen.getByText(/Your last upload was on 29 Dec\./)).toBeTruthy();
    expect(screen.getByText(/3 Jan 23:59 UTC/)).toBeTruthy();
    hidden = true;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.getByText('2 minutes')).toBeTruthy(); // no tick while hidden
    hidden = false;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(screen.getByText('1 minute')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(120_000));
    expect(screen.getByText('Uploads have closed. Results are waiting to be finalised.')).toBeTruthy();
    expect(screen.queryByText(/Your last upload/)).toBeNull();
  });
});

describe('fleet check moment', () => {
  it('says verified with the commitment date, or could not verify with the reason and never the success mark', () => {
    const { container } = render(<VerifyMoment result={{ ok: true }} committedAt="2026-12-01T00:00:05Z" play={false} />);
    expect(screen.getByRole('status').textContent).toBe('Fleet verified: matches the commitment published on 1 Dec 2026.');
    expect(container.querySelector('.verify--failed')).toBeNull();
    cleanup();
    const failed = render(<VerifyMoment result={{ ok: false, reason: 'this browser could not run the check.' }} committedAt="2026-12-01T00:00:05Z" play />);
    expect(screen.getByRole('status').textContent).toBe('Could not verify the fleet: this browser could not run the check.');
    expect(failed.container.querySelector('.verify--failed')).not.toBeNull();
    expect(failed.container.querySelector('.verify--play')).toBeNull();
    expect(screen.queryByText(/Fleet verified/)).toBeNull();
  });
});

describe('next battle links', () => {
  it('point at real rows on the Game options page', () => {
    const anchors = new Set(OPTION_NAMES.map(optionAnchor));
    const everything = notableOptions({ ...DEFAULT_RULES, hitMode: 'team', armour: 2, hideFleet: true, uploadWithinHours: 24, modes: ['CW'], bands: ['20m'] });
    expect(everything.length).toBeGreaterThan(5);
    for (const o of everything) expect(anchors.has(o.anchor), o.anchor).toBe(true);
    expect(notableOptions({ ...DEFAULT_RULES, hitMode: 'shared' })[0]!.anchor).toBe('option-hits');
    expect(notableOptions({ ...DEFAULT_RULES, fog: 'thick' })).toEqual([{ name: 'thick fog', anchor: 'option-fog' }]);
    expect(notableOptions({ ...DEFAULT_RULES, fog: 'fog' })).toEqual([{ name: 'fog', anchor: 'option-fog' }]);
    expect(anchors.has('option-fog')).toBe(true);
  });
});
