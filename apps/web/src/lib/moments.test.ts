import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RULES } from '@war-machines/game-engine';
import type { BoardCell, GameDetail, GameRules, LeaderboardEntry, PlayerGameState } from '@war-machines/shared';
import { emptyCells } from '../components/Board.js';
import {
  MAX_MOMENT_MS,
  ammo,
  ammoMessage,
  boardMoments,
  countdown,
  debrief,
  fleetDestroyedMessage,
  historyMoments,
  honourRoll,
  nextBattle,
  nudge,
  planMoments,
  podium,
  revealCaptions,
  useMomentSequence,
  type MomentSpec,
} from './moments.js';
import type { MomentId } from './seen-moments.js';

function stubMotion(reduce: boolean) {
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    value: (q: string) => ({ matches: reduce && q.includes('reduce'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }),
  });
}

const specs: MomentSpec[] = [
  { id: 'podium', durationMs: 2000 },
  { id: 'reveal', durationMs: 5000 },
  { id: 'fleetDestroyed', durationMs: 20_000 },
  { id: 'debrief', durationMs: 1500 },
];

describe('planMoments', () => {
  it('plays due moments in game order after the board replay, each readable within 8 s of starting', () => {
    const plan = planMoments(specs, new Set(), { reducedMotion: false, startAfterMs: 1000 });
    expect(plan.steps.map((s) => s.id)).toEqual(['fleetDestroyed', 'reveal', 'debrief', 'podium']);
    expect(plan.steps[0]).toEqual({ id: 'fleetDestroyed', startMs: 1000, endMs: 1000 + MAX_MOMENT_MS });
    for (const s of plan.steps) expect(s.endMs - s.startMs).toBeLessThanOrEqual(MAX_MOMENT_MS);
    for (let i = 1; i < plan.steps.length; i++) expect(plan.steps[i]!.startMs).toBe(plan.steps[i - 1]!.endMs);
    expect(plan.atRest).toEqual([]);
  });

  it('shows moments already seen at rest', () => {
    const plan = planMoments(specs, new Set<MomentId>(['reveal']), { reducedMotion: false });
    expect(plan.atRest).toEqual(['reveal']);
    expect(plan.steps.map((s) => s.id)).toEqual(['fleetDestroyed', 'debrief', 'podium']);
  });

  it('with reduced motion shows everything at rest at once', () => {
    const plan = planMoments(specs, new Set(), { reducedMotion: true });
    expect(plan.steps).toEqual([]);
    expect(plan.atRest).toEqual(['fleetDestroyed', 'reveal', 'debrief', 'podium']);
  });
});

describe('useMomentSequence', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as { matchMedia?: unknown }).matchMedia;
  });

  const two: MomentSpec[] = [
    { id: 'reveal', durationMs: 3000 },
    { id: 'debrief', durationMs: 1000 },
  ];

  it('plays each moment in turn, marking it seen when it starts', () => {
    stubMotion(false);
    const onSeen = vi.fn();
    const { result } = renderHook(() => useMomentSequence(two, { seen: new Set(), onSeen, key: 'k' }));
    expect(result.current.phase('reveal')).toBe('waiting');
    act(() => void vi.advanceTimersByTime(1));
    expect(result.current.phase('reveal')).toBe('playing');
    expect(result.current.phase('debrief')).toBe('waiting');
    expect(onSeen).toHaveBeenLastCalledWith(['reveal']);
    act(() => void vi.advanceTimersByTime(3000));
    expect(result.current.phase('reveal')).toBe('rest');
    expect(result.current.phase('debrief')).toBe('playing');
    act(() => void vi.advanceTimersByTime(1000));
    expect(result.current.active).toBe(false);
  });

  it('a restart with new data (after an upload) does not replay what this page already played', () => {
    stubMotion(false);
    const seen = new Set<MomentId>();
    const { result, rerender } = renderHook(({ k }) => useMomentSequence(two, { seen, onSeen: vi.fn(), key: k }), { initialProps: { k: 'a' } });
    act(() => void vi.advanceTimersByTime(5000));
    expect(result.current.phase('debrief')).toBe('rest');
    rerender({ k: 'b' });
    expect(result.current.phase('reveal')).toBe('rest');
    expect(result.current.phase('debrief')).toBe('rest');
    expect(result.current.active).toBe(false);
  });

  it('skipAll ends the sequence and marks every moment seen', () => {
    stubMotion(false);
    const onSeen = vi.fn();
    const { result } = renderHook(() => useMomentSequence(two, { seen: new Set(), onSeen, key: 'k' }));
    act(() => void vi.advanceTimersByTime(10));
    act(() => result.current.skipAll());
    expect(result.current.phase('reveal')).toBe('rest');
    expect(result.current.phase('debrief')).toBe('rest');
    expect(result.current.active).toBe(false);
    expect(onSeen).toHaveBeenLastCalledWith(['reveal', 'debrief']);
  });

  it('with reduced motion marks everything seen at once and never replays', () => {
    stubMotion(true);
    const onSeen = vi.fn();
    const { result } = renderHook(() => useMomentSequence(two, { seen: new Set(), onSeen, key: 'k' }));
    expect(result.current.reducedMotion).toBe(true);
    expect(result.current.phase('reveal')).toBe('rest');
    expect(onSeen).toHaveBeenCalledWith(['reveal', 'debrief']);
    act(() => result.current.replay('reveal'));
    expect(result.current.phase('reveal')).toBe('rest');
  });

  describe('a moment held until it is on screen', () => {
    const observers: { cb: IntersectionObserverCallback; el?: Element }[] = [];
    const show = (ratio: number) =>
      act(() => {
        for (const o of observers)
          o.cb([{ isIntersecting: ratio > 0, intersectionRatio: ratio, target: o.el } as IntersectionObserverEntry], {} as IntersectionObserver);
      });
    beforeEach(() => {
      observers.length = 0;
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          private o: { cb: IntersectionObserverCallback; el?: Element };
          constructor(cb: IntersectionObserverCallback) {
            this.o = { cb };
            observers.push(this.o);
          }
          observe(el: Element) {
            this.o.el = el;
          }
          disconnect() {
            observers.splice(observers.indexOf(this.o), 1);
          }
        },
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    const held: MomentSpec[] = [
      { id: 'debrief', durationMs: 1000 },
      { id: 'podium', durationMs: 2000, whenVisible: true },
    ];

    it('waits past its turn until scrolled into view, and only then counts as seen', () => {
      stubMotion(false);
      const onSeen = vi.fn();
      const { result } = renderHook(() => useMomentSequence(held, { seen: new Set(), onSeen, key: 'k' }));
      act(() => result.current.watch('podium')(document.createElement('section')));
      act(() => void vi.advanceTimersByTime(5000));
      expect(result.current.phase('debrief')).toBe('rest');
      expect(result.current.phase('podium')).toBe('waiting');
      expect(onSeen).not.toHaveBeenCalledWith(['podium']);
      show(0.2); // barely on screen: not yet
      expect(result.current.phase('podium')).toBe('waiting');
      show(0.8);
      expect(result.current.phase('podium')).toBe('playing');
      expect(onSeen).toHaveBeenLastCalledWith(['podium']);
      act(() => void vi.advanceTimersByTime(2000));
      expect(result.current.phase('podium')).toBe('rest');
    });

    it('plays at its turn when already on screen, and Skip ends it while held', () => {
      stubMotion(false);
      const { result } = renderHook(() => useMomentSequence(held, { seen: new Set(), onSeen: vi.fn(), key: 'k' }));
      act(() => result.current.watch('podium')(document.createElement('section')));
      show(1);
      act(() => void vi.advanceTimersByTime(1000));
      expect(result.current.phase('podium')).toBe('playing');

      const second = renderHook(() => useMomentSequence(held, { seen: new Set(), onSeen: vi.fn(), key: 'k' }));
      act(() => void vi.advanceTimersByTime(5000));
      expect(second.result.current.phase('podium')).toBe('waiting');
      act(() => second.result.current.skipAll());
      expect(second.result.current.phase('podium')).toBe('rest');
      expect(second.result.current.active).toBe(false);
    });
  });

  it('Show again replays one moment without touching what else is seen', () => {
    stubMotion(false);
    const onSeen = vi.fn();
    const { result } = renderHook(() => useMomentSequence(two, { seen: new Set<MomentId>(['reveal', 'debrief']), onSeen, key: 'k' }));
    expect(result.current.phase('reveal')).toBe('rest');
    const before = result.current.run('reveal');
    onSeen.mockClear();
    act(() => result.current.replay('reveal'));
    expect(result.current.phase('reveal')).toBe('playing');
    expect(result.current.phase('debrief')).toBe('rest');
    expect(result.current.run('reveal')).toBe(before + 1);
    act(() => void vi.advanceTimersByTime(3000));
    expect(result.current.phase('reveal')).toBe('rest');
    expect(onSeen).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

const RULES: GameRules = DEFAULT_RULES;
const DEC_END = '2027-01-01T00:00:00Z';

function game(state: GameDetail['state'], rules: Partial<GameRules> = {}): GameDetail {
  return {
    id: '2026-12',
    name: 'December 2026',
    startsAt: '2026-12-01T00:00:00Z',
    endsAt: DEC_END,
    submissionClosesAt: '2027-01-03T23:59:00Z',
    state,
    finalisedAt: state === 'completed' ? '2027-01-04T00:05:00Z' : null,
    fleetRevealed: state === 'completed',
    playerCount: 3,
    sequence: 1,
    replacesGameId: null,
    replacedByGameId: null,
    endedEarly: false,
    rules: { ...RULES, ...rules },
    rulesHash: 'h',
    engineVersion: '1.0.0',
    fleetCommitment: 'c',
    committedAt: '2026-12-01T00:00:05Z',
    rulesChanges: [],
    fog: null,
  };
}

function board(over: Partial<PlayerGameState> = {}, g = game('active')): PlayerGameState {
  return {
    game: g,
    counters: {
      eligibleQsos: 10,
      consumedQsos: 10,
      remainingAllowance: 240,
      onBoardContacts: 10,
      uniqueShots: 10,
      duplicateSquareContacts: 0,
      missingLocator: 0,
      outOfBoard: 0,
      takenSquares: 0,
      lateUploads: 0,
      hits: 2,
      machinesDestroyed: 0,
      score: 2,
    },
    cells: emptyCells(g.rules),
    destroyed: [],
    fleetStatus: [],
    achievements: [],
    qsosToFinalScore: 8,
    lastScoringAt: null,
    rank: 2,
    handicap: null,
    recalculatedAt: null,
    bestContact: null,
    lastUploadAt: '2026-12-29T10:00:00Z',
    fleetDestroyedAt: null,
    ...over,
  };
}

describe('reveal captions (Story 1)', () => {
  const cells = emptyCells(RULES);
  const set = (i: number, state: BoardCell['state']) => (cells[i] = { ...cells[i]!, state });
  set(21, 'destroyed');
  set(22, 'destroyed');
  set(44, 'hit');
  const fleet = [
    { ordinal: 0, name: 'Tank', cells: [21, 22] },
    { ordinal: 1, name: 'Command Vehicle', cells: [44, 54, 64] },
    { ordinal: 2, name: 'Fighter Squadron', cells: [66, 67, 68] },
  ];

  it('outlines only machines the viewer did not destroy, with what they found', () => {
    const plan = revealCaptions(fleet, cells);
    expect(plan.outlines.map((o) => o.ordinal)).toEqual([1, 2]);
    expect(plan.captions).toEqual([
      `Command Vehicle: ${cells[44]!.square}-${cells[64]!.square}, found 1 of 3 squares`,
      `Fighter Squadron: ${cells[66]!.square}-${cells[68]!.square}, never found`,
    ]);
    expect(plan.outlines[1]!.delay).toBeGreaterThan(plan.outlines[0]!.delay);
  });

  it('eight machines still fit the 8 s rule', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ordinal: i, name: `M${i}`, cells: [i * 10 + 5] }));
    const plan = revealCaptions(many, emptyCells(RULES));
    expect(plan.outlines).toHaveLength(8);
    expect(plan.durationMs).toBeLessThanOrEqual(MAX_MOMENT_MS);
  });
});

describe('debrief (Story 1)', () => {
  const base = { rank: 3, of: 18, score: 23, average: 14.2, hits: 9, shots: 41, destroyed: 2 };

  it('shows rank, points with the club average, accuracy, machines and the best contact on the own card', () => {
    const rows = debrief({ ...base, best: { workedCallsign: 'DL1XYZ', square: 'JO31', at: '2026-12-14T18:42:00Z', machineName: 'Tank' } }, true);
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ['Rank', '3 of 18'],
      ['Points', '23 (club average 14.2)'],
      ['Hits', '9 from 41 shots (22%)'],
      ['Machines destroyed', '2'],
      ['Best contact', 'DL1XYZ in JO31, 14 Dec 18:42 UTC, destroyed the Tank'],
    ]);
  });

  it('says "No hits this month." without a best contact, and never shows it on another player\'s card', () => {
    expect(debrief({ ...base, hits: 0, best: null }, true).at(-1)).toEqual({ label: 'Best contact', value: 'No hits this month.', wide: true });
    expect(debrief(base, false).map((r) => r.label)).not.toContain('Best contact');
  });
});

describe('fleet destroyed (Stories 2 and 3)', () => {
  it('individual months: contacts used and the tie-break reminder', () => {
    const s = board({ fleetDestroyedAt: '2026-12-14T18:42:00Z', qsosToFinalScore: 87 });
    expect(fleetDestroyedMessage(s)).toBe(
      'All targets destroyed at 14 Dec 18:42 UTC. You destroyed the whole fleet with 87 of your 250 contacts. Later contacts cannot add points, but ties are decided by machines destroyed, hits, fewer contacts needed and the earlier last scoring contact.',
    );
  });

  it('shared boards: the club', () => {
    const s = board({ fleetDestroyedAt: '2026-12-14T18:42:00Z' }, game('active', { hitMode: 'team' }));
    expect(fleetDestroyedMessage(s)).toBe('The club destroyed the whole fleet at 14 Dec 18:42 UTC.');
  });

  it('due moments follow the data-model table', () => {
    const ids = (s: PlayerGameState) => boardMoments(s).map((m) => m.id);
    expect(ids(board())).toEqual([]);
    expect(ids(board({ fleetDestroyedAt: '2026-12-14T18:42:00Z', achievements: ['fleet_destroyed'] }))).toEqual(['fleetDestroyed', 'badge']);
    expect(ids(board({ fleetDestroyedAt: '2026-12-14T18:42:00Z' }, game('active', { hitMode: 'shared' })))).toEqual(['fleetDestroyed', 'honourRoll']);
    // Once final: not shown, the debrief covers them; the honour roll card stays.
    expect(ids(board({ fleetDestroyedAt: '2026-12-14T18:42:00Z', achievements: ['fleet_destroyed'] }, game('completed')))).toEqual([]);
    const spent = board({ counters: { ...board().counters, consumedQsos: 250, remainingAllowance: 0 } });
    expect(ids(spent)).toEqual(['outOfAmmo']);
    expect(ids(board({}, game('closed')))).toEqual(['ceaseFire']);
  });

  it('history moments for a finalised month', () => {
    const ids = (o: Parameters<typeof historyMoments>[0]) => historyMoments(o).map((m) => m.id);
    expect(ids({ own: true, revealed: true, revealDurationMs: 2000, podium: true })).toEqual(['reveal', 'debrief', 'verify', 'podium']);
    expect(ids({ own: false, revealed: true, revealDurationMs: 2000, podium: true })).toEqual(['verify', 'podium']);
    expect(ids({ own: true, revealed: false, revealDurationMs: 0, podium: false })).toEqual(['debrief']);
  });
});

describe('honour roll (Story 3)', () => {
  it('lists everyone credited with a hit in first-hit order and who destroyed each machine', () => {
    const cells = emptyCells(RULES);
    cells[5] = { ...cells[5]!, state: 'destroyed', hitBy: ['M0TB'], claimedAt: '2026-12-03T00:00:00Z', claimedBy: 'M0TB' };
    cells[6] = { ...cells[6]!, state: 'hit', shotAt: '2026-12-02T00:00:00Z', hitBy: ['M0ME', 'M0TC'] };
    cells[7] = { ...cells[7]!, state: 'hit', shotAt: '2026-12-01T00:00:00Z' };
    const roll = honourRoll(
      {
        cells,
        destroyed: [
          { ordinal: 1, type: 'tank', name: 'Tank', length: 2, cells: [5], destroyedAt: '2026-12-05T00:00:00Z', destroyedBy: 'M0TB' },
          { ordinal: 0, type: 'command', name: 'Command Vehicle', length: 1, cells: [6], destroyedAt: '2026-12-04T00:00:00Z', destroyedBy: 'M0ME' },
        ],
        fleetDestroyedAt: '2026-12-05T00:00:00Z',
      },
      'M0ME',
    );
    expect(roll.callsigns).toEqual(['M0ME', 'M0TC', 'M0TB']);
    expect(roll.machines).toEqual([
      { name: 'Command Vehicle', by: 'M0ME' },
      { name: 'Tank', by: 'M0TB' },
    ]);
    expect(roll.lastFell).toBe('2026-12-05T00:00:00Z');
  });
});

describe('podium (Story 4)', () => {
  const e = (rank: number, callsign: string, score: number): LeaderboardEntry => ({
    rank,
    callsign,
    score,
    uniqueShots: 0,
    hits: 0,
    machinesDestroyed: 0,
    consumedQsos: 0,
    shotsFired: 0,
    qsosToFinalScore: null,
    lastScoringAt: null,
    achievements: [],
    handicap: null,
  });

  it('places 1 to 3, tied players share a step, provisional standings give none', () => {
    const entries = [e(1, 'G4AAA', 30), e(1, 'G4BBB', 30), e(3, 'G4CCC', 20), e(4, 'G4DDD', 5)];
    expect(podium({ provisional: false, entries })).toEqual([
      { place: 1, callsigns: ['G4AAA', 'G4BBB'], score: 30 },
      { place: 3, callsigns: ['G4CCC'], score: 20 },
    ]);
    expect(podium({ provisional: false, entries: [e(1, 'G4AAA', 3)] })).toEqual([{ place: 1, callsigns: ['G4AAA'], score: 3 }]);
    expect(podium({ provisional: true, entries })).toEqual([]);
  });
});

describe('ammunition (Story 5)', () => {
  it('counts up from the value last shown and says when it is spent', () => {
    expect(ammo(187, 250, 100)).toEqual({ used: 187, allowance: 250, spent: false, fromFraction: 0.4, fraction: 0.748 });
    expect(ammo(187, 250, null).fromFraction).toBe(0);
    const spent = ammo(250, 250, 200);
    expect(spent.spent).toBe(true);
    expect(ammoMessage(spent, 23)).toBe('Your 250 contacts are used up. Your board is locked in at 23 points. Your rank can still change as others upload.');
    expect(ammoMessage(ammo(187, 250, 0), 3)).toBe('187 of your 250 contacts used, 63 left.');
  });

  it('late uploads use no allowance, so they never move the counter', () => {
    const s = board({ counters: { ...board().counters, consumedQsos: 10, lateUploads: 40 } });
    expect(ammo(s.counters.consumedQsos, s.game.rules.qsoAllowance, null).used).toBe(10);
  });

  it('with both fleet destroyed and spent, fleet destroyed comes first', () => {
    const s = board({ fleetDestroyedAt: '2026-12-14T18:42:00Z', counters: { ...board().counters, consumedQsos: 250, remainingAllowance: 0 } });
    expect(planMoments(boardMoments(s), new Set(), { reducedMotion: false }).steps.map((x) => x.id)).toEqual(['fleetDestroyed', 'outOfAmmo']);
  });
});

describe('cease fire (Story 6)', () => {
  const now = Date.parse('2027-01-01T19:55:00Z');

  it('counts down to the close of uploads', () => {
    expect(countdown('2027-01-03T23:59:00Z', now)).toBe('2 days 4 hours');
    expect(countdown('2027-01-01T23:58:00Z', now)).toBe('4 hours 3 minutes');
    expect(countdown('2027-01-01T19:58:30Z', now)).toBe('3 minutes');
    expect(countdown('2027-01-01T19:00:00Z', now)).toBeNull();
  });

  it('nudges only players who uploaded for the month before it ended, with allowance left', () => {
    const closed = game('closed');
    expect(nudge(board({}, closed), now)).toBe('Your last upload was on 29 Dec. Contacts from the rest of December can still count until 3 Jan 23:59 UTC.');
    expect(nudge(board({ lastUploadAt: '2027-01-01T10:00:00Z' }, closed), now)).toBeNull(); // uploaded since
    expect(nudge(board({ counters: { ...board().counters, remainingAllowance: 0 } }, closed), now)).toBeNull();
    expect(nudge(board({}, game('active')), now)).toBeNull();
    const none = { ...board().counters, eligibleQsos: 0, consumedQsos: 0 };
    expect(nudge(board({ counters: none }, closed), now)).toBeNull(); // nothing uploaded for the month
    // A contact in a mode that does not count still means they uploaded for the month.
    expect(nudge(board({ counters: { ...none, missingLocator: 1 } }, closed), now)).not.toBeNull();
  });

  it('with an upload deadline: says so, and stops once the end of the month is past the deadline', () => {
    const g = game('closed', { uploadWithinHours: 24 });
    expect(nudge(board({}, g), Date.parse('2027-01-01T10:00:00Z'))).toBe(
      'Your last upload was on 29 Dec. Contacts from the rest of December can still count until 3 Jan 23:59 UTC, if uploaded within 24 hours of the contact.',
    );
    expect(nudge(board({}, g), Date.parse('2027-01-02T00:00:00Z'))).toBeNull();
  });
});

describe('next battle (Story 7)', () => {
  const jan = (state: GameDetail['state'], rules: Partial<GameRules> = {}): GameDetail => ({
    ...game(state, rules),
    id: '2027-01',
    name: 'January 2027',
    startsAt: '2027-01-01T00:00:00Z',
    endsAt: '2027-02-01T00:00:00Z',
  });

  it('under way, about to start, or missing', () => {
    const now = Date.parse('2027-01-07T12:00:00Z');
    const n = nextBattle(jan('active', { armour: 2, hideFleet: true }), now)!;
    expect(n.text).toBe('January 2027 is under way, 25 days left.');
    expect(n.board).toBe(RULES.region.name);
    expect(n.options).toEqual([
      { name: 'armoured machines (2 hits)', anchor: 'option-armour' },
      { name: 'hidden fleet', anchor: 'option-hidden-fleet' },
    ]);
    expect(nextBattle(jan('scheduled'), Date.parse('2026-12-29T00:00:00Z'))!.text).toBe('January 2027 starts in 3 days (1 Jan 00:00 UTC).');
    expect(nextBattle(null, now)).toBeNull();
  });
});
