/** Recent on-air activity in a board square, from PSKReporter via our Worker (ADR-0015). */
import { useEffect, useState } from 'react';
import type { SquareActivity } from '@war-machines/shared';
import { get } from '../lib/api.js';

/**
 * PSKReporter's live map, filtered to stations sending from this grid square. Parameters are the
 * map's own form values (pskmap.html: what=grid, txrx=tx, timerange in seconds); `preset` makes the
 * map apply them. Its code limits grid searches to 15 minutes, so that is the range asked for. The
 * player's own browser queries PSKReporter, so this works even while our server is backing off.
 */
export function pskReporterMapUrl(square: string): string {
  return `https://pskreporter.info/pskmap.html?preset&callsign=${encodeURIComponent(square)}&what=grid&txrx=tx&timerange=900`;
}

function MapLink({ square, children }: { square: string; children: string }) {
  return (
    <a href={pskReporterMapUrl(square)} target="_blank" rel="noopener">
      {children}
    </a>
  );
}

function ago(iso: string, now: number): string {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  return min < 1 ? 'just now' : min === 1 ? '1 min ago' : `${min} min ago`;
}

export function SquareActivityPanel({ square }: { square: string }) {
  const [data, setData] = useState<SquareActivity | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    setData(null);
    setFailed(false);
    get<SquareActivity>(`/activity/${square}`, ctrl.signal)
      .then(setData)
      .catch((e: unknown) => {
        if ((e as Error).name !== 'AbortError') setFailed(true);
      });
    return () => ctrl.abort();
  }, [square]);

  const now = Date.now();
  let body;
  if (failed || (data && !data.available))
    body = (
      <>
        <p>
          <MapLink square={square}>{`See who is on the air from ${square} on PSKReporter's live map`}</MapLink>
        </p>
        <p className="small muted">Activity can&apos;t be shown here right now{data?.reason ? ` (${data.reason})` : ''}.</p>
      </>
    );
  else if (!data) body = <p className="muted">Checking who is on the air from {square}…</p>;
  else if (data.stations === 0) body = <p>Nobody has been heard transmitting from {square} in the last hour.</p>;
  else
    body = (
      <>
        <p>
          <strong>
            {data.stations} station{data.stations === 1 ? '' : 's'}
          </strong>{' '}
          heard transmitting from {square} in the last hour{data.stale ? ' (older data; PSKReporter is not responding)' : ''}. Recently heard:
        </p>
        <ul className="activity__list">
          {data.recent.map((r) => (
            <li key={r.callsign}>
              <span className="mono">{r.callsign}</span>
              {r.band || r.mode ? ` · ${[r.band, r.mode].filter(Boolean).join(' ')}` : ''} · {ago(r.lastHeard, now)}
            </li>
          ))}
        </ul>
      </>
    );
  return (
    <div className="details__wide activity" aria-live="polite">
      <dt>On the air now</dt>
      <dd>
        {body}
        <p className="small muted">
          Reception reports from{' '}
          <a href="https://pskreporter.info/" rel="noopener">
            PSKReporter
          </a>
          , updated every 15 minutes (<MapLink square={square}>{`live map for ${square}`}</MapLink>). Being heard does not mean a station is in the hidden
          fleet.
        </p>
      </dd>
    </div>
  );
}
