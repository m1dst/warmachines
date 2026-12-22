/**
 * End-of-game moments (spec 014): which moments are due, the order they play in, and the text and
 * numbers they show. Pure functions here are unit tested; the hooks only add timers and state.
 * Every moment also has a text line saying the same thing, and with a reduced-motion preference
 * every moment is shown in its finished state at once.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { BestContact, BoardCell, GameDetail, LeaderboardResponse, PublicGameRules, PlayerGameState, RevealedMachine } from '@war-machines/shared';
import { modesLabel } from '@war-machines/shared';
import { pct, plural } from './format.js';
import type { MomentId } from './seen-moments.js';

/** Game order: the board's own replay comes first (`startAfterMs`), then these. */
export const MOMENT_ORDER: readonly MomentId[] = ['fleetDestroyed', 'badge', 'honourRoll', 'outOfAmmo', 'ceaseFire', 'reveal', 'debrief', 'verify', 'podium'];

/** A moment's message must be readable within this long of it starting (FR-1405). */
export const MAX_MOMENT_MS = 8000;

export interface MomentSpec {
  id: MomentId;
  /** How long the moment plays before it is at rest. Clamped to MAX_MOMENT_MS. */
  durationMs: number;
  /**
   * Hold the moment until its frame is on screen (see `watch`): when its turn comes it keeps
   * waiting until scrolled into view, and only then plays and counts as seen. Later moments do not
   * wait for it, so give it to the last moment of a sequence.
   */
  whenVisible?: boolean;
}

export interface PlannedStep {
  id: MomentId;
  startMs: number;
  endMs: number;
}

export interface MomentPlan {
  steps: PlannedStep[];
  /** Moments shown at rest straight away: already seen, or everything with reduced motion. */
  atRest: MomentId[];
}

const orderOf = (id: MomentId) => MOMENT_ORDER.indexOf(id);

/** Orders the due moments and gives each its start and end time. */
export function planMoments(specs: readonly MomentSpec[], seen: ReadonlySet<MomentId>, opts: { reducedMotion: boolean; startAfterMs?: number }): MomentPlan {
  const sorted = [...specs].sort((a, b) => orderOf(a.id) - orderOf(b.id));
  if (opts.reducedMotion) return { steps: [], atRest: sorted.map((s) => s.id) };
  const steps: PlannedStep[] = [];
  const atRest: MomentId[] = [];
  let t = Math.max(0, opts.startAfterMs ?? 0);
  for (const s of sorted) {
    if (seen.has(s.id)) {
      atRest.push(s.id);
      continue;
    }
    const d = Math.max(0, Math.min(MAX_MOMENT_MS, s.durationMs));
    steps.push({ id: s.id, startMs: t, endMs: t + d });
    t += d;
  }
  return { steps, atRest };
}

export type MomentPhase = 'waiting' | 'playing' | 'rest';

export interface MomentSequence {
  phase: (id: MomentId) => MomentPhase;
  /** Changes each time a moment starts playing, so its elements are redrawn and animate again. */
  run: (id: MomentId) => number;
  /** True while any moment is waiting or playing. */
  active: boolean;
  /** Ends the whole sequence: every moment at rest and marked seen. */
  skipAll: () => void;
  /** Plays one moment again ("Show again"); nothing else changes. Does nothing with reduced motion. */
  replay: (id: MomentId) => void;
  /** A ref for the frame of a `whenVisible` moment, so the sequence knows when it is on screen. */
  watch: (id: MomentId) => (el: Element | null) => void;
  reducedMotion: boolean;
}

/** How much of a held moment must be on screen before it plays. */
const VISIBLE_RATIO = 0.5;

/**
 * Plays the due moments in order. A moment counts as seen once it starts (a player who leaves
 * partway sees it at rest next time). `key` restarts the sequence when the data it belongs to changes.
 */
export function useMomentSequence(
  specs: readonly MomentSpec[],
  opts: { seen: ReadonlySet<MomentId>; onSeen: (ids: MomentId[]) => void; startAfterMs?: number; key: string | null },
): MomentSequence {
  const reducedMotion = usePrefersReducedMotion();
  const [phases, setPhases] = useState<Partial<Record<MomentId, MomentPhase>>>({});
  const [runs, setRuns] = useState<Partial<Record<MomentId, number>>>({});
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Held moments: which are on screen, which are due but still off screen (with how long they play),
  // and one observer per watched frame.
  const onScreen = useRef(new Set<MomentId>());
  const held = useRef(new Map<MomentId, number>());
  const watchers = useRef(new Map<MomentId, { ref: (el: Element | null) => void; observer: IntersectionObserver | null }>());
  // Moments marked seen by this sequence, so a restart (new data after an upload) does not replay
  // them; forgotten when a different seen set (another month or player) comes in.
  const seenHere = useRef<{ base: ReadonlySet<MomentId>; ids: Set<MomentId> }>({ base: opts.seen, ids: new Set() });
  if (seenHere.current.base !== opts.seen) seenHere.current = { base: opts.seen, ids: new Set() };
  const markSeen = (ids: MomentId[]) => {
    for (const id of ids) seenHere.current.ids.add(id);
    latest.current.opts.onSeen(ids);
  };
  const latest = useRef({ specs, opts, markSeen });
  latest.current = { specs, opts, markSeen };
  const clear = () => {
    for (const t of timers.current) clearTimeout(t);
    timers.current = [];
    held.current.clear();
  };
  const start = (id: MomentId, durationMs: number) => {
    setPhases((p) => ({ ...p, [id]: 'playing' }));
    setRuns((r) => ({ ...r, [id]: (r[id] ?? 0) + 1 }));
    latest.current.markSeen([id]);
    timers.current.push(setTimeout(() => setPhases((p) => ({ ...p, [id]: 'rest' })), durationMs));
  };
  const startRef = useRef(start);
  startRef.current = start;
  const specKey = specs.map((s) => `${s.id}:${s.durationMs}`).join(',');

  // A layout effect, so the plan is in place before the browser paints: with a plain effect, the
  // first render (no phases yet, so every moment "at rest") showed moments that were about to wait.
  useLayoutEffect(() => {
    clear();
    const { specs: list, opts: o } = latest.current;
    if (o.key === null || list.length === 0) {
      setPhases({});
      return;
    }
    const seen = new Set([...o.seen, ...seenHere.current.ids]);
    const plan = planMoments(list, seen, { reducedMotion, startAfterMs: o.startAfterMs });
    const next: Partial<Record<MomentId, MomentPhase>> = {};
    for (const id of plan.atRest) next[id] = 'rest';
    for (const s of plan.steps) next[s.id] = 'waiting';
    setPhases(next);
    const unseen = plan.atRest.filter((id) => !seen.has(id));
    if (unseen.length) latest.current.markSeen(unseen);
    for (const s of plan.steps) {
      const hold = list.some((x) => x.id === s.id && x.whenVisible);
      timers.current.push(
        setTimeout(() => {
          if (hold && !onScreen.current.has(s.id)) held.current.set(s.id, s.endMs - s.startMs);
          else startRef.current(s.id, s.endMs - s.startMs);
        }, s.startMs),
      );
    }
    return clear;
    // Restart only when the data, the set of moments or the motion preference changes.
  }, [opts.key, specKey, reducedMotion]);

  const skipAll = useCallback(() => {
    clear();
    const ids = latest.current.specs.map((s) => s.id);
    setPhases((p) => Object.fromEntries(Object.keys(p).map((id) => [id, 'rest'])) as Partial<Record<MomentId, MomentPhase>>);
    latest.current.markSeen(ids);
  }, []);

  const replay = useCallback(
    (id: MomentId) => {
      if (reducedMotion) return;
      const spec = latest.current.specs.find((s) => s.id === id);
      if (!spec) return;
      setPhases((p) => ({ ...p, [id]: 'playing' }));
      setRuns((r) => ({ ...r, [id]: (r[id] ?? 0) + 1 }));
      timers.current.push(setTimeout(() => setPhases((p) => ({ ...p, [id]: 'rest' })), Math.min(MAX_MOMENT_MS, spec.durationMs)));
    },
    [reducedMotion],
  );

  const watch = useCallback((id: MomentId) => {
    const known = watchers.current.get(id);
    if (known) return known.ref;
    const entry: { ref: (el: Element | null) => void; observer: IntersectionObserver | null } = { ref: () => {}, observer: null };
    entry.ref = (el) => {
      entry.observer?.disconnect();
      entry.observer = null;
      onScreen.current.delete(id);
      if (!el) return;
      // No observer (old browsers, tests): treat the frame as on screen, as before.
      if (typeof IntersectionObserver === 'undefined') {
        onScreen.current.add(id);
        return;
      }
      entry.observer = new IntersectionObserver(
        (seen) => {
          const visible = seen.some((e) => e.isIntersecting && e.intersectionRatio >= VISIBLE_RATIO);
          if (!visible) {
            onScreen.current.delete(id);
            return;
          }
          onScreen.current.add(id);
          const durationMs = held.current.get(id);
          if (durationMs !== undefined) {
            held.current.delete(id);
            startRef.current(id, durationMs);
          }
        },
        { threshold: [0, VISIBLE_RATIO, 1] },
      );
      entry.observer.observe(el);
    };
    watchers.current.set(id, entry);
    return entry.ref;
  }, []);

  const values = Object.values(phases);
  return {
    phase: (id) => phases[id] ?? 'rest',
    run: (id) => runs[id] ?? 0,
    active: values.some((p) => p !== 'rest'),
    skipAll,
    replay,
    watch,
    reducedMotion,
  };
}

/**
 * The current time, refreshed every `everyMs` while the page is visible (the cease-fire clock). No
 * server requests: only the display changes.
 */
export function useNow(everyMs = 60_000, enabled = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer === null) timer = setInterval(() => setNow(Date.now()), everyMs);
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') stop();
      else {
        setNow(Date.now());
        start();
      }
    };
    if (document.visibilityState !== 'hidden') start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [everyMs, enabled]);
  return now;
}

/** How long the board's own replay of new squares lasts, so the moments start after it. */
export function replayLength(fresh: { cells: ReadonlyMap<number, { delay: number }>; machines: ReadonlyMap<number, number> } | null): number {
  if (!fresh) return 0;
  let end = 0;
  for (const c of fresh.cells.values()) end = Math.max(end, c.delay + 700);
  for (const d of fresh.machines.values()) end = Math.max(end, d + 500);
  return end;
}

// ---------------------------------------------------------------------------
// Reduced motion
// ---------------------------------------------------------------------------

const REDUCE = '(prefers-reduced-motion: reduce)';

function reducedNow(): boolean {
  // Without matchMedia (older engines, tests) nothing should move.
  return typeof globalThis.matchMedia !== 'function' || globalThis.matchMedia(REDUCE).matches;
}

function subscribeReduced(onChange: () => void): () => void {
  if (typeof globalThis.matchMedia !== 'function') return () => undefined;
  const mq = globalThis.matchMedia(REDUCE);
  mq.addEventListener?.('change', onChange);
  return () => mq.removeEventListener?.('change', onChange);
}

/** True when the viewer prefers reduced motion (or the browser cannot say). */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, reducedNow, () => true);
}

// ---------------------------------------------------------------------------
// What each moment says (pure builders, unit tested)
// ---------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "14 Dec" (UTC). */
export function dayMonth(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "14 Dec 18:42 UTC". */
export function shortUtc(iso: string): string {
  return `${dayMonth(iso)} ${new Date(iso).toISOString().slice(11, 16)} UTC`;
}

const isMonthWideRules = (rules: PublicGameRules) => rules.hitMode === 'shared' || rules.hitMode === 'team';

// ---- Reveal (Story 1) ----

/** Gap between machines appearing; up to 8 machines fit in the 8 s rule with the last fade. */
export const REVEAL_STEP_MS = 850;
export const REVEAL_FADE_MS = 700;

export interface RevealPlan {
  outlines: { ordinal: number; cells: number[]; delay: number }[];
  /** One caption per outlined machine, in the order they appear. */
  captions: string[];
  /** How long the reveal plays. */
  durationMs: number;
}

/**
 * The machines the viewer did not destroy, outlined one at a time over their own board, each with a
 * caption. "Found" means squares hit on the board the viewer sees (the shared board in shared and
 * team months).
 */
export function revealCaptions(fleet: readonly Pick<RevealedMachine, 'ordinal' | 'name' | 'cells'>[], cells: readonly BoardCell[]): RevealPlan {
  const byIndex = new Map(cells.map((c) => [c.index, c]));
  const missed = fleet.filter((m) => !m.cells.every((c) => byIndex.get(c)?.state === 'destroyed'));
  const step = missed.length ? Math.min(REVEAL_STEP_MS, Math.floor((MAX_MOMENT_MS - REVEAL_FADE_MS) / missed.length)) : 0;
  const outlines = missed.map((m, i) => ({ ordinal: m.ordinal, cells: [...m.cells], delay: i * step }));
  const captions = missed.map((m) => {
    const squares = [...m.cells].sort((a, b) => a - b).map((c) => byIndex.get(c)?.square ?? String(c));
    const range = squares.length > 1 ? `${squares[0]}-${squares[squares.length - 1]}` : squares[0];
    const found = m.cells.filter((c) => {
      const s = byIndex.get(c)?.state;
      return s === 'hit' || s === 'destroyed';
    }).length;
    return `${m.name}: ${range}, ${found === 0 ? 'never found' : `found ${found} of ${m.cells.length} squares`}`;
  });
  return { outlines, captions, durationMs: missed.length ? (missed.length - 1) * step + REVEAL_FADE_MS : 0 };
}

// ---- Debrief (Story 1) ----

export interface DebriefInput {
  rank: number | null;
  /** Players in the final standings. */
  of: number | null;
  score: number;
  /** Club average points, or null when unknown. */
  average: number | null;
  hits: number;
  shots: number;
  destroyed: number;
  /** The viewer's own best contact; leave undefined on another player's debrief. */
  best?: BestContact | null;
}

export interface DebriefRow {
  label: string;
  value: string;
  wide?: boolean;
}

/** The debrief card's lines. The best contact only appears on the player's own card (FR-1441a). */
export function debrief(d: DebriefInput, own: boolean): DebriefRow[] {
  const rows: DebriefRow[] = [
    { label: 'Rank', value: d.rank === null ? 'Not ranked' : d.of ? `${d.rank} of ${d.of}` : String(d.rank) },
    { label: 'Points', value: d.average === null ? String(d.score) : `${d.score} (club average ${d.average.toFixed(1)})` },
    { label: 'Hits', value: `${d.hits} from ${plural(d.shots, 'shot')} (${pct(d.hits, d.shots)})` },
    { label: 'Machines destroyed', value: String(d.destroyed) },
  ];
  if (own) {
    const b = d.best;
    rows.push({
      label: 'Best contact',
      wide: true,
      value: b ? `${b.workedCallsign} in ${b.square}, ${shortUtc(b.at)}${b.machineName ? `, destroyed the ${b.machineName}` : ''}` : 'No hits this month.',
    });
  }
  return rows;
}

// ---- Fleet destroyed (Stories 2 and 3) ----

export function fleetDestroyedMessage(s: Pick<PlayerGameState, 'qsosToFinalScore' | 'fleetDestroyedAt' | 'game'>): string {
  const at = s.fleetDestroyedAt ? shortUtc(s.fleetDestroyedAt) : '';
  if (isMonthWideRules(s.game.rules)) return `The club destroyed the whole fleet at ${at}.`;
  const used = s.qsosToFinalScore ?? 0;
  return `All targets destroyed at ${at}. You destroyed the whole fleet with ${used} of your ${s.game.rules.qsoAllowance} contacts. Later contacts cannot add points, but ties are decided by machines destroyed, hits, fewer contacts needed and the earlier last scoring contact.`;
}

/** How long each moment plays. */
export const MOMENT_MS: Record<MomentId, number> = {
  fleetDestroyed: 2600,
  badge: 600,
  honourRoll: 900,
  outOfAmmo: 1600,
  ceaseFire: 600,
  reveal: 0, // set from the reveal plan
  debrief: 900,
  verify: 1200,
  podium: 2200,
};

/**
 * The board page's moments that apply now (data-model "Moment states"). Fleet destroyed and out of
 * ammunition are not shown once the month is final: the debrief covers them.
 */
export function boardMoments(s: PlayerGameState): MomentSpec[] {
  const final = s.game.state === 'completed';
  const out: MomentSpec[] = [];
  const spec = (id: MomentId) => out.push({ id, durationMs: MOMENT_MS[id] });
  if (!final && s.fleetDestroyedAt) spec('fleetDestroyed');
  if (!final && !isMonthWideRules(s.game.rules) && s.achievements.includes('fleet_destroyed')) spec('badge');
  if (isMonthWideRules(s.game.rules) && s.fleetDestroyedAt) spec('honourRoll');
  if (!final && ammo(s.counters.consumedQsos, s.game.rules.qsoAllowance, null).spent) spec('outOfAmmo');
  if (s.game.state === 'closed') spec('ceaseFire');
  return out;
}

/** The history page's moments for a finalised month. */
export function historyMoments(o: { own: boolean; revealDurationMs: number; revealed: boolean; podium: boolean }): MomentSpec[] {
  const out: MomentSpec[] = [];
  if (o.own) {
    if (o.revealed) out.push({ id: 'reveal', durationMs: o.revealDurationMs });
    out.push({ id: 'debrief', durationMs: MOMENT_MS.debrief });
  }
  if (o.revealed) out.push({ id: 'verify', durationMs: MOMENT_MS.verify });
  // The podium sits below the debrief and the board: it plays when scrolled into view.
  if (o.podium) out.push({ id: 'podium', durationMs: MOMENT_MS.podium, whenVisible: true });
  return out;
}

// ---- Honour roll (Story 3) ----

export interface HonourRoll {
  callsigns: string[];
  machines: { name: string; by: string | null }[];
  lastFell: string | null;
}

/** Everyone credited with a hit on the shared board, in first-hit order, and who destroyed each machine. */
export function honourRoll(s: Pick<PlayerGameState, 'cells' | 'destroyed' | 'fleetDestroyedAt'>, me: string): HonourRoll {
  const hitCells = s.cells
    .filter((c) => c.state === 'hit' || c.state === 'destroyed')
    .sort((a, b) => {
      const ta = a.shotAt ?? a.claimedAt ?? '';
      const tb = b.shotAt ?? b.claimedAt ?? '';
      return ta < tb ? -1 : ta > tb ? 1 : a.index - b.index;
    });
  const seen = new Set<string>();
  const callsigns: string[] = [];
  const add = (c: string) => {
    if (!seen.has(c)) {
      seen.add(c);
      callsigns.push(c);
    }
  };
  for (const c of hitCells) {
    if (c.hitBy) c.hitBy.forEach(add);
    else if (c.claimedBy) add(c.claimedBy);
    else add(me);
  }
  return {
    callsigns,
    machines: [...s.destroyed].sort((a, b) => (a.destroyedAt < b.destroyedAt ? -1 : 1)).map((d) => ({ name: d.name, by: d.destroyedBy ?? null })),
    lastFell: s.fleetDestroyedAt,
  };
}

// ---- Ammunition (Story 5) ----

export interface Ammo {
  used: number;
  allowance: number;
  spent: boolean;
  /** Where the counter starts during a replay, as a fraction of the allowance. */
  fromFraction: number;
  fraction: number;
}

export function ammo(used: number, allowance: number, lastUsed: number | null): Ammo {
  const cap = Math.max(1, allowance);
  const from = Math.min(lastUsed ?? 0, used);
  return { used, allowance, spent: used >= allowance, fromFraction: Math.min(1, from / cap), fraction: Math.min(1, used / cap) };
}

/** `score` null: thick fog hides it (spec 017). */
export function ammoMessage(a: Ammo, score: number | null): string {
  if (a.spent && score === null)
    return `Your ${a.allowance} contacts are used up. Your board is locked in; the fog hides how you did until the results are final.`;
  return a.spent
    ? `Your ${a.allowance} contacts are used up. Your board is locked in at ${plural(score ?? 0, 'point')}. Your rank can still change as others upload.`
    : `${a.used} of your ${a.allowance} contacts used, ${a.allowance - a.used} left.`;
}

// ---- Cease fire (Story 6) ----

/** "2 days 4 hours", "5 hours 3 minutes", "3 minutes"; null once the time has passed. */
export function countdown(untilIso: string, nowMs: number): string | null {
  const left = Math.floor((Date.parse(untilIso) - nowMs) / 60_000);
  if (left <= 0) return null;
  const d = Math.floor(left / 1440);
  const h = Math.floor((left % 1440) / 60);
  const m = left % 60;
  if (d > 0) return h ? `${plural(d, 'day')} ${plural(h, 'hour')}` : plural(d, 'day');
  if (h > 0) return m ? `${plural(h, 'hour')} ${plural(m, 'minute')}` : plural(h, 'hour');
  return plural(Math.max(1, m), 'minute');
}

/**
 * The "you can still upload" nudge (FR-1431): only for a player who uploaded something for the month,
 * whose last upload was before the month ended, with allowance left; with an upload deadline only
 * while contacts made at the end of the month can still be uploaded in time.
 */
export function nudge(s: Pick<PlayerGameState, 'game' | 'counters' | 'lastUploadAt'>, nowMs: number): string | null {
  const g = s.game;
  if (g.state !== 'closed' || !s.lastUploadAt) return null;
  const c = s.counters;
  // "Uploaded something for the month": any contact in it, counting or not.
  if (c.eligibleQsos + c.missingLocator + c.outOfBoard + c.lateUploads === 0) return null;
  if (Date.parse(s.lastUploadAt) >= Date.parse(g.endsAt)) return null;
  if (c.remainingAllowance <= 0) return null;
  const within = g.rules.uploadWithinHours;
  if (within !== undefined && Date.parse(g.endsAt) + within * 3_600_000 <= nowMs) return null;
  const month = g.name.split(' ')[0] ?? g.name;
  return `Your last upload was on ${dayMonth(s.lastUploadAt)}. Contacts from the rest of ${month} can still count until ${shortUtc(g.submissionClosesAt)}${
    within !== undefined ? `, if uploaded within ${plural(within, 'hour')} of the contact` : ''
  }.`;
}

// ---- Podium (Story 4) ----

export interface PodiumStep {
  place: 1 | 2 | 3;
  callsigns: string[];
  score: number;
}

/** Places 1 to 3 of final standings; tied players share a step. None for provisional standings. */
export function podium(lb: Pick<LeaderboardResponse, 'provisional' | 'entries'>): PodiumStep[] {
  if (lb.provisional) return [];
  const steps: PodiumStep[] = [];
  for (const e of lb.entries) {
    // Final standings always carry ranks and scores (thick fog has cleared by then).
    if (e.rank === null || e.score === null || e.rank > 3) break;
    const step = steps.find((s) => s.place === e.rank);
    if (step) step.callsigns.push(e.callsign);
    else steps.push({ place: e.rank as 1 | 2 | 3, callsigns: [e.callsign], score: e.score });
  }
  return steps;
}

// ---- Next battle (Story 7) ----

/** The month's options that differ from the usual set, with their entry on the Game options page. */
export function notableOptions(rules: PublicGameRules): { name: string; anchor: string }[] {
  const out: { name: string; anchor: string }[] = [];
  if (rules.hitMode === 'shared') out.push({ name: 'first come, first served', anchor: 'option-hits' });
  if (rules.hitMode === 'team') out.push({ name: 'team game', anchor: 'option-hits' });
  if ((rules.armour ?? 1) > 1) out.push({ name: `armoured machines (${rules.armour} hits)`, anchor: 'option-armour' });
  if (rules.hideFleet) out.push({ name: 'hidden fleet', anchor: 'option-hidden-fleet' });
  if (rules.fog) out.push({ name: rules.fog === 'thick' ? 'thick fog' : 'fog', anchor: 'option-fog' });
  if (rules.uploadWithinHours !== undefined) out.push({ name: `upload within ${plural(rules.uploadWithinHours, 'hour')}`, anchor: 'option-upload-deadline' });
  if (rules.modes !== undefined && rules.modes !== 'all')
    out.push({ name: rules.modeChoice ? modesLabel(rules) : `${rules.modes.join(', ')} only`, anchor: 'option-modes-that-count' });
  if (rules.bands !== undefined && rules.bands !== 'all') out.push({ name: `${rules.bands.join(', ')} only`, anchor: 'option-bands-that-count' });
  return out;
}

export interface NextBattle {
  name: string;
  text: string;
  board: string;
  options: { name: string; anchor: string }[];
}

export function nextBattle(next: GameDetail | null, nowMs: number): NextBattle | null {
  if (!next || next.state === 'completed') return null;
  const days = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - nowMs) / 86_400_000));
  let text: string;
  if (next.state === 'scheduled') text = `${next.name} starts in ${plural(days(next.startsAt), 'day')} (${shortUtc(next.startsAt)}).`;
  else if (next.state === 'active') text = `${next.name} is under way, ${plural(days(next.endsAt), 'day')} left.`;
  else text = `${next.name} has ended; uploads are open until ${shortUtc(next.submissionClosesAt)}.`;
  return { name: next.name, text, board: next.rules.region.name, options: notableOptions(next.rules) };
}
