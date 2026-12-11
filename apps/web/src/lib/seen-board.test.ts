/** What is new on a board since the player last looked. */
import { describe, expect, it } from 'vitest';
import type { BoardCell } from '@war-machines/shared';
import { freshSince, freshSummary, seenFrom } from './seen-board.js';

const cell = (index: number, extra: Partial<BoardCell> = {}): BoardCell => ({
  index,
  label: `C${index}`,
  square: `JO${index}`,
  state: 'unplayed',
  blocked: false,
  ...extra,
});

const fleet = [
  { ordinal: 1, name: 'Tank', destroyed: false },
  { ordinal: 2, name: 'Walker', destroyed: false },
];

describe('freshSince', () => {
  it('replays everything on a first look, in the order the shots were fired', () => {
    const cells = [cell(0, { state: 'hit', shotAt: '2026-12-02T10:00:00Z' }), cell(1, { state: 'miss', shotAt: '2026-12-01T10:00:00Z' }), cell(2)];
    const f = freshSince(null, cells, fleet);
    expect(f.firstLook).toBe(true);
    expect([...f.cells.keys()]).toEqual([1, 0]);
    expect(f.cells.get(1)).toEqual({ kind: 'shot', delay: 300 });
    expect(f.cells.get(0)!.kind).toBe('hit');
    expect(f.cells.get(0)!.delay).toBeGreaterThan(300);
    expect(freshSummary(f)).toBeNull();
  });

  it('shows only what changed since the stored look, including more damage and new kills', () => {
    const before = [cell(0, { state: 'hit', damage: { hits: 1, needed: 2 } }), cell(1, { state: 'miss' }), cell(2)];
    const seen = seenFrom(before, fleet);
    const after = [
      cell(0, { state: 'destroyed', damage: { hits: 2, needed: 2 }, machineName: 'Tank' }),
      cell(1, { state: 'miss' }),
      cell(2, { state: 'miss' }),
      cell(3, { state: 'hit', claimedBy: 'DL1ABC' }),
    ];
    const nowFleet = [{ ...fleet[0]!, destroyed: true }, fleet[1]!];
    const f = freshSince(seen, after, nowFleet);
    expect(f.firstLook).toBe(false);
    expect(new Map([...f.cells].map(([i, c]) => [i, c.kind]))).toEqual(
      new Map([
        [0, 'destroyed'],
        [2, 'shot'],
        [3, 'hit'],
      ]),
    );
    expect(f.counts).toEqual({ hits: 1, misses: 1, others: 1, fired: 0 });
    // The fleet stamp comes after the last square.
    expect(f.machines.get(1)).toBeGreaterThan(Math.max(...[...f.cells.values()].map((c) => c.delay)));
    expect(freshSummary(f)).toBe('New since you last looked: 1 hit, 1 miss, 1 square hit by another player and Tank destroyed.');
  });

  it('stamps squares already hit when their machine falls, without counting them as new hits', () => {
    const seen = seenFrom([cell(0, { state: 'hit' }), cell(1)], fleet);
    const f = freshSince(
      seen,
      [cell(0, { state: 'destroyed', machineName: 'Tank' }), cell(1, { state: 'destroyed', machineName: 'Tank' })],
      [{ ...fleet[0]!, destroyed: true }, fleet[1]!],
    );
    expect(f.cells.get(0)!.kind).toBe('destroyed');
    expect(f.counts).toEqual({ hits: 1, misses: 0, others: 0, fired: 0 });
    expect(freshSummary(f)).toBe('New since you last looked: 1 hit and Tank destroyed.');
  });

  it('has nothing to show when the board has not changed', () => {
    const cells = [cell(0, { state: 'miss' })];
    const f = freshSince(seenFrom(cells, fleet), cells, fleet);
    expect(f.cells.size).toBe(0);
    expect(f.machines.size).toBe(0);
    expect(freshSummary(f)).toBeNull();
  });

  it('keeps the replay short however many squares are new', () => {
    const cells = Array.from({ length: 400 }, (_, i) => cell(i, { state: 'miss' }));
    const f = freshSince(null, cells, fleet);
    expect(Math.max(...[...f.cells.values()].map((c) => c.delay))).toBeLessThanOrEqual(1800);
  });
});

describe('thick fog (spec 017)', () => {
  it('fired squares fade in like a shot and are never counted as hits', () => {
    const seen = seenFrom([cell(0)], fleet);
    const f = freshSince(
      seen,
      [cell(0, { state: 'fired', shotAt: '2026-12-02T10:00:00Z' }), cell(1, { state: 'fired', shotAt: '2026-12-03T10:00:00Z' })],
      fleet,
    );
    expect([...f.cells.values()].map((c) => c.kind)).toEqual(['shot', 'shot']);
    expect(f.counts).toEqual({ misses: 0, hits: 0, others: 0, fired: 2 });
    expect(freshSummary(f)).toBe('New since you last looked: 2 squares fired at in the fog.');
  });
});
