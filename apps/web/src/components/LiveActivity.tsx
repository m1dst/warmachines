/** Live heatmap of on-air activity, from the PSKReporter MQTT feed in the browser (ADR-0017). */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  HEAT_LEVELS,
  LIVE_WINDOW_MS,
  liveActivityPreferred,
  liveFeed,
  setLiveActivityPreferred,
  type CountingFilter,
  type LiveSnapshot,
  type SquareLive,
} from '../lib/live-spots.js';
import { utc } from '../lib/format.js';

/** Viewer's on/off choice, remembered in this browser. */
export function useLivePreference(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(liveActivityPreferred);
  return [
    on,
    (next: boolean) => {
      setLiveActivityPreferred(next);
      setOn(next);
      // Disconnect straight away rather than after the grace period used for page changes.
      if (!next) setTimeout(() => liveFeed.stopIfIdle(), 0);
    },
  ];
}

/** Attaches the board to the shared feed while `enabled`; returns the live snapshot, or null when off. */
export function useLiveActivity(enabled: boolean, squares: readonly string[], filter: CountingFilter): LiveSnapshot | null {
  const snap = useSyncExternalStore(liveFeed.subscribe, liveFeed.getSnapshot, liveFeed.getSnapshot);
  const key = JSON.stringify([squares, filter.bands ?? 'all', filter.modes ?? 'all']);
  // `key` captures squares and filter, so the feed only restarts when they really change.
  const stable = useMemo(() => ({ squares, filter }), [key]);
  useEffect(() => {
    if (!enabled) return;
    return liveFeed.attach(stable.squares, stable.filter);
  }, [enabled, stable]);
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;
    const onVis = () => liveFeed.setHidden(document.visibilityState === 'hidden');
    onVis();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [enabled]);
  return enabled ? snap : null;
}

export function LiveStatusLine({ snap, filterText }: { snap: LiveSnapshot; filterText: string | null }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(t);
  }, []);
  let text: string;
  if (snap.status === 'live') {
    let stations = 0;
    for (const s of snap.squares.values()) stations += s.stations;
    text =
      `Live: ${stations} station${stations === 1 ? '' : 's'} heard transmitting from ${snap.squares.size} square${snap.squares.size === 1 ? '' : 's'} in the last 15 minutes` +
      (filterText ? ` (${filterText})` : '') +
      '.' +
      listeningNote(snap, now);
  } else if (snap.status === 'connecting') text = 'Connecting to the live PSKReporter feed…';
  else if (snap.status === 'paused') text = 'Live feed paused while this page is hidden.';
  else if (snap.status === 'retrying') {
    const s = snap.retryAt ? Math.max(1, Math.round((snap.retryAt - now) / 1000)) : null;
    text = `The live feed is not reachable right now${s ? `; trying again in ${s} s` : ''}.`;
  } else text = 'Live feed off.';
  return (
    <p className="live-status small" role="status">
      <span className={`live-dot live-dot--${snap.status}`} aria-hidden="true" /> {text}
    </p>
  );
}

const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/**
 * While the 15-minute window is not yet a full picture, says why: listening started recently, or
 * there was a gap (page hidden, feed unreachable) that has not yet aged out. Empty otherwise.
 */
export function listeningNote(snap: Pick<LiveSnapshot, 'since' | 'gap'>, now: number): string {
  if (snap.since === null) return '';
  const since = `Listening since ${utc(new Date(snap.since).toISOString())}`;
  const { gap } = snap;
  if (gap && now - gap.to < LIVE_WINDOW_MS) {
    const span = `between ${hhmm(gap.from)} and ${hhmm(gap.to)} UTC`;
    const what = gap.reason === 'hidden' ? `paused ${span} while the page was hidden` : `the feed was unreachable ${span}`;
    return ` ${since}, but ${what}, so the picture is incomplete until ${hhmm(gap.to + LIVE_WINDOW_MS)} UTC.`;
  }
  if (now - snap.since < LIVE_WINDOW_MS) return ` ${since}, so the picture fills in over 15 minutes.`;
  return '';
}

export function HeatLegend() {
  return (
    <div className="heat-legend small">
      <span className="muted">Stations heard per square, last 15 min:</span>
      <ul aria-label="Heatmap key">
        {HEAT_LEVELS.map((l, i) => (
          <li key={l.label}>
            <span className={`heat-legend__swatch heat--${i + 1}`} aria-hidden="true" />
            {l.label}
          </li>
        ))}
      </ul>
      <span className="muted">
        Reception reports from{' '}
        <a href="https://pskreporter.info/" rel="noopener">
          PSKReporter
        </a>{' '}
        via its live feed. Being heard says nothing about the hidden fleet.
      </span>
    </div>
  );
}

function ago(at: number, now: number): string {
  const min = Math.max(0, Math.round((now - at) / 60000));
  return min < 1 ? 'just now' : min === 1 ? '1 min ago' : `${min} min ago`;
}

/** Details-panel content for one square while the live feed is on. */
export function LiveSquareList({ square, live, status }: { square: string; live: SquareLive | undefined; status: LiveSnapshot['status'] }) {
  const now = Date.now();
  if (!live || live.stations === 0)
    return (
      <p>
        {status === 'live'
          ? `Nobody heard transmitting from ${square} in the last 15 minutes (since this page started listening).`
          : `Waiting for the live feed…`}
      </p>
    );
  return (
    <>
      <p>
        <strong>
          {live.stations} station{live.stations === 1 ? '' : 's'}
        </strong>{' '}
        heard transmitting from {square} in the last 15 minutes. Most recent:
      </p>
      <ul className="activity__list">
        {live.recent.map((r) => (
          <li key={r.callsign}>
            <span className="mono">{r.callsign}</span>
            {r.band || r.mode ? ` · ${[r.band, r.mode].filter(Boolean).join(' ')}` : ''} · {ago(r.at, now)}
          </li>
        ))}
      </ul>
    </>
  );
}
