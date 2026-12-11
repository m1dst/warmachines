/**
 * What is new on a player's board since they last looked, so the board can play it in (new shots
 * appear in the order they were fired, then newly destroyed machines are stamped in the fleet list).
 * The last-seen state lives in this browser only; with nothing stored, everything already on the
 * board counts as new, so a first look replays the whole board.
 */
import { useEffect, useMemo } from 'react';
import type { BoardCell } from '@war-machines/shared';

export type FreshKind = 'shot' | 'hit' | 'destroyed';

export interface FreshCell {
  kind: FreshKind;
  /** When this square's animation starts, in ms after the board appears. */
  delay: number;
}

export interface FreshMachine {
  ordinal: number;
  name: string;
}

export interface FreshSince {
  cells: Map<number, FreshCell>;
  machines: Map<number, number>;
  /** Nothing stored for this board in this browser. */
  firstLook: boolean;
  /** `fired`: thick fog (spec 017), squares fired at whose result is hidden. */
  counts: { misses: number; hits: number; others: number; fired: number };
  destroyed: FreshMachine[];
}

interface Seen {
  cells: Record<string, string>;
  destroyed: number[];
}

type Fleet = readonly { ordinal: number; name: string; destroyed: boolean }[];

const START_MS = 300;
const STEP_MAX_MS = 90;
/** The whole replay stays within about this long, however many squares are new. */
const SPREAD_MS = 1500;

/** Everything about a square that is worth showing again when it changes; '' while untouched. */
export function cellSignature(c: BoardCell): string {
  if (c.state === 'unplayed' && !c.claimedBy) return '';
  return [c.state, c.damage?.hits ?? '', c.claimedBy ?? '', c.hitBy?.length ?? ''].join('|');
}

export function seenFrom(cells: readonly BoardCell[], fleet: Fleet): Seen {
  const out: Seen = { cells: {}, destroyed: fleet.filter((m) => m.destroyed).map((m) => m.ordinal) };
  for (const c of cells) {
    const s = cellSignature(c);
    if (s) out.cells[c.index] = s;
  }
  return out;
}

export function freshSince(seen: Seen | null, cells: readonly BoardCell[], fleet: Fleet): FreshSince {
  const changed = cells.filter((c) => {
    const s = cellSignature(c);
    return s !== '' && s !== (seen?.cells[c.index] ?? '');
  });
  // Replay in the order the shots were fired; squares with no time keep board order after them.
  const when = (c: BoardCell) => c.shotAt ?? c.claimedAt ?? '￿';
  changed.sort((a, b) => (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : a.index - b.index));
  const step = changed.length ? Math.min(STEP_MAX_MS, SPREAD_MS / changed.length) : 0;
  const result: FreshSince = {
    cells: new Map(),
    machines: new Map(),
    firstLook: seen === null,
    counts: { misses: 0, hits: 0, others: 0, fired: 0 },
    destroyed: [],
  };
  changed.forEach((c, i) => {
    const kind: FreshKind = c.state === 'destroyed' ? 'destroyed' : c.state === 'hit' ? 'hit' : 'shot';
    result.cells.set(c.index, { kind, delay: Math.round(START_MS + i * step) });
    // Count only new shots and new damage: a square already hit that turns "destroyed" because the
    // rest of its machine fell is stamped again, but it is not a new hit.
    const prev = seen?.cells[c.index] ?? '';
    const newShot = prev === '' || prev.split('|')[1] !== String(c.damage?.hits ?? '');
    if (!newShot) return;
    if (c.claimedBy) result.counts.others++;
    else if (c.state === 'fired') result.counts.fired++;
    else if (c.state === 'miss') result.counts.misses++;
    else result.counts.hits++;
  });
  const before = new Set(seen?.destroyed ?? []);
  const after = START_MS + changed.length * step + 200;
  fleet
    .filter((m) => m.destroyed && !before.has(m.ordinal))
    .forEach((m, i) => {
      result.machines.set(m.ordinal, Math.round(after + i * 250));
      result.destroyed.push({ ordinal: m.ordinal, name: m.name });
    });
  return result;
}

const storageKey = (callsign: string, gameId: string) => `wm.seenBoard.v1.${callsign}.${gameId}`;

/** The fog-lifting animation has played for this month in this browser (spec 017). */
export function fogLiftSeen(gameId: string): boolean {
  try {
    return globalThis.localStorage?.getItem(`wm.fogCleared.${gameId}`) === '1';
  } catch {
    return true; // No storage: never replay the lift on every visit.
  }
}

export function markFogLiftSeen(gameId: string): void {
  try {
    globalThis.localStorage?.setItem(`wm.fogCleared.${gameId}`, '1');
  } catch {
    // Storage full or blocked: the lift may play again; nothing else depends on it.
  }
}

function load(callsign: string, gameId: string): Seen | null {
  try {
    const raw = globalThis.localStorage?.getItem(storageKey(callsign, gameId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Seen;
    return v && typeof v.cells === 'object' && Array.isArray(v.destroyed) ? v : null;
  } catch {
    return null;
  }
}

function save(callsign: string, gameId: string, seen: Seen): void {
  try {
    globalThis.localStorage?.setItem(storageKey(callsign, gameId), JSON.stringify(seen));
  } catch {
    /* storage unavailable: every visit is a first look */
  }
}

/** What is new on this board since the last look in this browser; marks it seen once shown. */
export function useFreshSince(callsign: string, gameId: string | null, cells: readonly BoardCell[] | null, fleet: Fleet | null): FreshSince | null {
  const fresh = useMemo(
    () => (gameId && cells && fleet ? freshSince(load(callsign, gameId), cells, fleet) : null),
    // The stored state is read once per board load: saving it below must not cancel the replay.
    [callsign, gameId, cells, fleet],
  );
  useEffect(() => {
    if (gameId && cells && fleet) save(callsign, gameId, seenFrom(cells, fleet));
  }, [callsign, gameId, cells, fleet]);
  return fresh;
}

/** One sentence for the board page, or null on a first look or when nothing changed. */
export function freshSummary(f: FreshSince): string | null {
  if (f.firstLook) return null;
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const parts: string[] = [];
  if (f.counts.hits) parts.push(n(f.counts.hits, 'hit', 'hits'));
  if (f.counts.misses) parts.push(n(f.counts.misses, 'miss', 'misses'));
  if (f.counts.fired) parts.push(n(f.counts.fired, 'square fired at in the fog', 'squares fired at in the fog'));
  if (f.counts.others) parts.push(n(f.counts.others, 'square hit by another player', 'squares hit by other players'));
  if (f.destroyed.length) parts.push(`${f.destroyed.map((m) => m.name).join(', ')} destroyed`);
  if (!parts.length) return null;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `New since you last looked: ${list}.`;
}
