/**
 * The countdown to the next battle, shown while no game is running: the month's games were all
 * finalised early, so the current game is completed and the next month's game starts at its end.
 */
import { useEffect } from 'react';
import { gameDisplayName, nextMonthGameId, type GameDetail } from '@war-machines/shared';
import { useApp } from '../lib/app-state.js';
import { countdown, useNow } from '../lib/moments.js';
import { utc } from '../lib/format.js';

/** True when no game is running: the current game is already final. */
export function noGameRunning(g: GameDetail | null): boolean {
  return g?.state === 'completed';
}

/** "January 2027 starts in 6 days 3 hours (2027-01-01 00:00 UTC)." */
export function nextBattleText(last: Pick<GameDetail, 'id' | 'endsAt'>, nowMs: number): string {
  const next = nextMonthGameId(last.id);
  const name = next ? gameDisplayName(next) : 'The next battle';
  const left = countdown(last.endsAt, nowMs);
  return left ? `${name} starts in ${left} (${utc(last.endsAt)}).` : `${name} is starting now.`;
}

export function NextBattleCountdown({ last, className }: { last: GameDetail; className?: string }) {
  const { refresh } = useApp();
  const now = useNow(30_000);
  const started = Date.parse(last.endsAt) <= now;
  // Once it starts, load the new game so the page switches to it.
  useEffect(() => {
    if (started) void refresh();
  }, [started, refresh]);
  return (
    <span className={className} role="timer" aria-live="off">
      {nextBattleText(last, now)}
    </span>
  );
}
