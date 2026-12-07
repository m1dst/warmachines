import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadSeen, markSeen, saveLastUsed, seenMomentsKey } from './seen-moments.js';

// Node's own experimental localStorage hides jsdom's here, so provide a simple in-memory one.
const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
beforeEach(() => {
  const data = new Map<string, string>();
  const mem = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
  Object.defineProperty(globalThis, 'localStorage', { value: mem, configurable: true });
});
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'localStorage', original);
  else delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('seen moments', () => {
  it('uses one key per player (or "public") and month', () => {
    expect(seenMomentsKey('G4ABC', '2026-12')).toBe('wm.seenMoments.v1.G4ABC.2026-12');
    expect(seenMomentsKey(null, '2026-12')).toBe('wm.seenMoments.v1.public.2026-12');
  });

  it('starts empty, then remembers moments marked seen and the last ammunition count', () => {
    expect([...loadSeen('G4ABC', '2026-12').seen]).toEqual([]);
    markSeen('G4ABC', '2026-12', ['reveal', 'debrief']);
    markSeen('G4ABC', '2026-12', ['reveal', 'podium']);
    saveLastUsed('G4ABC', '2026-12', 187);
    const s = loadSeen('G4ABC', '2026-12');
    expect([...s.seen].sort()).toEqual(['debrief', 'podium', 'reveal']);
    expect(s.lastUsed).toBe(187);
    expect(JSON.parse(localStorage.getItem('wm.seenMoments.v1.G4ABC.2026-12')!)).toEqual({ seen: ['reveal', 'debrief', 'podium'], lastUsed: 187 });
    // Other players and months are separate.
    expect(loadSeen('G4ABC', '2026-11').seen.size).toBe(0);
    expect(loadSeen(null, '2026-12').seen.size).toBe(0);
  });

  it('ignores unknown ids and unreadable values', () => {
    localStorage.setItem(seenMomentsKey('G4ABC', '2026-12'), JSON.stringify({ seen: ['reveal', 'confetti', 7], lastUsed: -3 }));
    expect([...loadSeen('G4ABC', '2026-12').seen]).toEqual(['reveal']);
    expect(loadSeen('G4ABC', '2026-12').lastUsed).toBeNull();
    localStorage.setItem(seenMomentsKey('G4ABC', '2026-12'), '{not json');
    expect(loadSeen('G4ABC', '2026-12').seen.size).toBe(0);
    markSeen('G4ABC', '2026-12', ['nonsense' as never]);
    expect(loadSeen('G4ABC', '2026-12').seen.size).toBe(0);
  });

  it('never throws when storage is blocked', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      get: () => {
        throw new Error('blocked');
      },
      configurable: true,
    });
    expect(() => markSeen('G4ABC', '2026-12', ['reveal'])).not.toThrow();
    expect(() => saveLastUsed('G4ABC', '2026-12', 3)).not.toThrow();
    expect(loadSeen('G4ABC', '2026-12').seen.size).toBe(0);
  });

  it('leaves the board replay state alone', () => {
    localStorage.setItem('wm.seenBoard.v1.G4ABC.2026-12', '{"cells":{},"destroyed":[]}');
    markSeen('G4ABC', '2026-12', ['reveal']);
    expect(localStorage.getItem('wm.seenBoard.v1.G4ABC.2026-12')).toBe('{"cells":{},"destroyed":[]}');
  });
});
