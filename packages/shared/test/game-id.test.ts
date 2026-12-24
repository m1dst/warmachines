import { describe, expect, it } from 'vitest';
import { earlyEndAt, gameDisplayName, gameMonthWindow, isGameId, nextMonthGameId, parseGameId, replacementId } from '../src/index.js';

// Spec 015, ADR-0025: a month's first game is YYYY-MM; replacements add a letter b..i.
describe('game ids', () => {
  it('accepts month ids and replacement ids b to i', () => {
    for (const id of ['2026-12', '2026-12b', '2026-12c', '2026-12i', '2027-01']) expect(isGameId(id), id).toBe(true);
  });

  it('refuses anything else', () => {
    for (const id of ['2026-12j', '2026-13', '2026-12B', '2026-12-2', '2026-12a', '2026-00', '26-12', '', '2026-12bb']) expect(isGameId(id), id).toBe(false);
  });

  it('parses the month and sequence', () => {
    expect(parseGameId('2026-12')).toEqual({ monthId: '2026-12', seq: 1 });
    expect(parseGameId('2026-12b')).toEqual({ monthId: '2026-12', seq: 2 });
    expect(parseGameId('2026-12c')).toEqual({ monthId: '2026-12', seq: 3 });
    expect(parseGameId('2026-12i')).toEqual({ monthId: '2026-12', seq: 9 });
    expect(parseGameId('2026-12j')).toBeNull();
  });

  it('builds replacement ids', () => {
    expect(replacementId('2026-12', 2)).toBe('2026-12b');
    expect(replacementId('2026-12', 9)).toBe('2026-12i');
    expect(() => replacementId('2026-12', 1)).toThrow();
    expect(() => replacementId('2026-12', 10)).toThrow();
    expect(() => replacementId('2026-13', 2)).toThrow();
  });

  it('names games for people', () => {
    expect(gameDisplayName('2026-12')).toBe('December 2026');
    expect(gameDisplayName('2026-12b')).toBe('December 2026 (game 2)');
    expect(gameDisplayName('nonsense')).toBe('nonsense');
  });

  it('gives the calendar month window of any game id', () => {
    expect(gameMonthWindow('2026-12b')).toEqual(gameMonthWindow('2026-12'));
    expect(gameMonthWindow('2026-12')).toEqual({ start: Date.UTC(2026, 11, 1) / 1000, end: Date.UTC(2027, 0, 1) / 1000 });
    expect(gameMonthWindow('x')).toBeNull();
  });

  it('finds the next month from any game id', () => {
    expect(nextMonthGameId('2026-12')).toBe('2027-01');
    expect(nextMonthGameId('2026-12b')).toBe('2027-01');
    expect(nextMonthGameId('x')).toBeNull();
  });

  it('sorts newest first with plain string order', () => {
    expect(['2026-12', '2027-01', '2026-12b', '2026-11'].sort().reverse()).toEqual(['2027-01', '2026-12b', '2026-12', '2026-11']);
  });
});

describe('earlyEndAt', () => {
  it('is the finalise moment when a game was finalised before its end, else its end', () => {
    expect(earlyEndAt({ endsAt: '2027-01-01T00:00:00Z', finalisedAt: '2026-12-24T20:46:39Z' })).toBe('2026-12-24T20:46:39Z');
    expect(earlyEndAt({ endsAt: '2026-12-10T10:20:22Z', finalisedAt: '2026-12-10T10:20:22Z' })).toBe('2026-12-10T10:20:22Z');
    expect(earlyEndAt({ endsAt: '2026-12-10T10:20:22Z', finalisedAt: null })).toBe('2026-12-10T10:20:22Z');
  });
});
