/**
 * Which end-of-game moments (spec 014) this browser has already played, per player and month, so
 * each plays once and then shows at rest. Kept only in this browser (spec 014 clarification 1):
 * nothing is sent to the server. Separate from the board's own replay state (`wm.seenBoard.v1.*`).
 * Storage that is missing, blocked or holds a broken value only means moments play again.
 */
import { useCallback, useMemo, useRef } from 'react';

export const MOMENT_IDS = ['fleetDestroyed', 'badge', 'outOfAmmo', 'ceaseFire', 'reveal', 'debrief', 'verify', 'podium', 'honourRoll'] as const;
export type MomentId = (typeof MOMENT_IDS)[number];

const KNOWN = new Set<string>(MOMENT_IDS);

export interface SeenMoments {
  seen: ReadonlySet<MomentId>;
  /** Contacts used when the ammunition counter was last shown, or null. */
  lastUsed: number | null;
}

interface Stored {
  seen: MomentId[];
  lastUsed?: number;
}

export function seenMomentsKey(callsign: string | null, gameId: string): string {
  return `wm.seenMoments.v1.${callsign || 'public'}.${gameId}`;
}

function read(callsign: string | null, gameId: string): Stored {
  try {
    const raw = globalThis.localStorage?.getItem(seenMomentsKey(callsign, gameId));
    if (!raw) return { seen: [] };
    const v = JSON.parse(raw) as Partial<Stored> | null;
    const seen = Array.isArray(v?.seen) ? v.seen.filter((id): id is MomentId => typeof id === 'string' && KNOWN.has(id)) : [];
    const lastUsed = typeof v?.lastUsed === 'number' && Number.isFinite(v.lastUsed) && v.lastUsed >= 0 ? v.lastUsed : undefined;
    return lastUsed === undefined ? { seen } : { seen, lastUsed };
  } catch {
    return { seen: [] };
  }
}

function write(callsign: string | null, gameId: string, value: Stored): void {
  try {
    globalThis.localStorage?.setItem(seenMomentsKey(callsign, gameId), JSON.stringify(value));
  } catch {
    /* storage unavailable: moments simply play again next time */
  }
}

export function loadSeen(callsign: string | null, gameId: string): SeenMoments {
  const s = read(callsign, gameId);
  return { seen: new Set(s.seen), lastUsed: s.lastUsed ?? null };
}

export function markSeen(callsign: string | null, gameId: string, ids: readonly MomentId[]): void {
  const s = read(callsign, gameId);
  const seen = [...new Set([...s.seen, ...ids.filter((id) => KNOWN.has(id))])];
  write(callsign, gameId, { ...s, seen });
}

export function saveLastUsed(callsign: string | null, gameId: string, used: number): void {
  const s = read(callsign, gameId);
  write(callsign, gameId, { ...s, lastUsed: used });
}

/**
 * The moments seen for this player and month, read once per (callsign, month) so that marking a
 * moment seen while it plays does not change what the page planned to play.
 */
export function useSeenMoments(
  callsign: string | null,
  gameId: string | null,
): SeenMoments & { markSeen: (ids: readonly MomentId[]) => void; saveLastUsed: (used: number) => void } {
  const initial = useMemo(() => (gameId ? loadSeen(callsign, gameId) : { seen: new Set<MomentId>(), lastUsed: null }), [callsign, gameId]);
  const ids = useRef({ callsign, gameId });
  ids.current = { callsign, gameId };
  const mark = useCallback((list: readonly MomentId[]) => {
    const { callsign: c, gameId: g } = ids.current;
    if (g) markSeen(c, g, list);
  }, []);
  const last = useCallback((used: number) => {
    const { callsign: c, gameId: g } = ids.current;
    if (g) saveLastUsed(c, g, used);
  }, []);
  return { ...initial, markSeen: mark, saveLastUsed: last };
}
