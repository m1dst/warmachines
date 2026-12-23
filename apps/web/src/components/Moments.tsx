/**
 * End-of-game moments (spec 014): stamps, the radar sweep, the debrief dispatch, the podium and the
 * other cards shown when a month ends for a player. Every moment pairs its visual with a text line
 * that says the same thing; visuals are aria-hidden. Animations live in styles.css and are all
 * switched off under prefers-reduced-motion.
 */
import type { CSSProperties, ReactNode, Ref } from 'react';
import type { MonthSummary } from '@war-machines/shared';
import { dayMonth, shortUtc, type Ammo, type DebriefRow, type HonourRoll, type MomentPhase, type NextBattle, type PodiumStep } from '../lib/moments.js';
import { plural } from '../lib/format.js';
import { Link } from '../lib/router.js';

export interface MomentFrameProps {
  phase: MomentPhase;
  /** Accessible name of the moment's region. */
  label: string;
  /** The text equivalent: every fact the moment shows. Leave out when the visual is itself text (a card). */
  text?: ReactNode;
  /** Changes on every play, so the visual is redrawn and animates again. */
  run?: number;
  reducedMotion: boolean;
  onSkip?: () => void;
  onReplay?: () => void;
  className?: string;
  /** While waiting, keep the moment's space (hidden) instead of rendering nothing: a moment that plays when scrolled into view needs a frame to watch. */
  holdSpace?: boolean;
  /** Ref for the frame's region (see MomentSequence.watch). */
  frameRef?: Ref<HTMLElement>;
  children?: ReactNode;
}

/**
 * One moment: its visual, its text line (a polite status region) and the Skip / Show again buttons.
 * A moment still waiting its turn renders nothing, or with `holdSpace` an invisible placeholder.
 */
export function MomentFrame({ phase, label, text, run = 0, reducedMotion, onSkip, onReplay, className, holdSpace, frameRef, children }: MomentFrameProps) {
  if (phase === 'waiting' && !holdSpace) return null;
  return (
    <section ref={frameRef} className={`moment moment--${phase}${className ? ` ${className}` : ''}`} aria-label={label}>
      {children ? (
        <div className="moment__visual" key={run}>
          {children}
        </div>
      ) : null}
      {text !== undefined && text !== null ? (
        <div className="moment__text" role="status">
          {text}
        </div>
      ) : null}
      {phase === 'playing' && onSkip ? (
        <button type="button" className="moment__skip" onClick={onSkip}>
          Skip
        </button>
      ) : null}
      {phase === 'rest' && onReplay && !reducedMotion ? (
        <button type="button" className="linkbtn moment__again" onClick={onReplay}>
          Show again
        </button>
      ) : null}
    </section>
  );
}

/**
 * Skip and Show again for a moment that plays on the board, for the board's caption (Board
 * `momentControls`): Skip while it plays, Show again once it rests (not with reduced motion).
 */
export function MomentButtons({
  phase,
  reducedMotion,
  onSkip,
  onReplay,
  replayLabel = 'Show again',
}: {
  phase: MomentPhase;
  reducedMotion: boolean;
  onSkip: () => void;
  onReplay: () => void;
  replayLabel?: string;
}) {
  if (phase === 'playing')
    return (
      <button type="button" className="board__replay" onClick={onSkip}>
        Skip
      </button>
    );
  if (phase === 'rest' && !reducedMotion)
    return (
      <button type="button" className="board__replay" onClick={onReplay}>
        {replayLabel}
      </button>
    );
  return null;
}

/** One radar sweep across the board (fleet destroyed). Visual only. */
export function RadarSweep({ play }: { play: boolean }) {
  return <span className={`radar-sweep${play ? ' radar-sweep--play' : ''}`} aria-hidden="true" />;
}

/** The debrief: a field dispatch on buff paper. Its definition list is its own text equivalent. */
export function DebriefCard({ month, callsign, rows, play }: { month: string; callsign: string; rows: readonly DebriefRow[]; play: boolean }) {
  return (
    <article className={`dispatch${play ? ' dispatch--play' : ''}`} aria-label={`Debrief for ${callsign}, ${month}`}>
      <h2 className="dispatch__head">
        <Stamp text="Debrief" tone="red" />
        <span>{month}</span>
        <span className="mono">{callsign}</span>
      </h2>
      <dl>
        {rows.map((r) => (
          <div key={r.label} className={r.wide ? 'dispatch__wide' : undefined}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

/** Shared and team months: everyone credited with a hit, and who destroyed each machine. */
export function HonourRollCard({ roll }: { roll: HonourRoll }) {
  return (
    <section className="honour" aria-label="Honour roll">
      <h2 className="h4">Fleet destroyed by</h2>
      <ul className="honour__calls">
        {roll.callsigns.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      {roll.machines.length ? (
        <ul className="small">
          {roll.machines.map((m) => (
            <li key={m.name}>
              {m.name}
              {m.by ? (
                <>
                  {' '}
                  destroyed by <span className="mono">{m.by}</span>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {roll.lastFell ? <p className="small muted">The last machine fell at {shortUtc(roll.lastFell)}.</p> : null}
    </section>
  );
}

/** Contacts used out of the allowance; spent shows a shell casing. */
export function AmmoCounter({ a, play, durationMs }: { a: Ammo; play: boolean; durationMs: number }) {
  return (
    <div
      className={`ammo${a.spent ? ' ammo--spent' : ''}${play ? ' ammo--play' : ''}`}
      style={{ ['--ammo-from' as string]: String(a.fromFraction / Math.max(a.fraction, 0.0001)), ['--ammo-ms' as string]: `${durationMs}ms` }}
    >
      <div className="ammo__label">
        <span>
          {a.spent ? (
            <svg className="ammo__casing" viewBox="0 0 12 20" aria-hidden="true" focusable="false">
              <path d="M3 4h6v14H3z" fill="currentColor" opacity="0.85" />
              <path d="M2 18h8v2H2zM4 1h4l1 3H3z" fill="currentColor" />
            </svg>
          ) : null}
          Contacts
        </span>
        <span className="ammo__count">
          {a.used} / {a.allowance}
        </span>
      </div>
      <div className="ammo__bar" aria-hidden="true">
        <div className="ammo__fill" style={{ width: `${a.fraction * 100}%` }} />
      </div>
    </div>
  );
}

/** Grace period: a mission clock counting down to when uploads close. */
export function CeaseFire({ month, closesAt, left, nudgeText }: { month: string; closesAt: string; left: string | null; nudgeText: string | null }) {
  return (
    <div className="notice ceasefire">
      <p className="ceasefire__title">CEASE FIRE</p>
      {left ? (
        <p>
          {month} has ended. Uploads close in <span className="ceasefire__clock">{left}</span> ({shortUtc(closesAt)}); standings are provisional.
        </p>
      ) : (
        <p>Uploads have closed. Results are waiting to be finalised.</p>
      )}
      {left && nudgeText ? <p className="small">{nudgeText}</p> : null}
    </div>
  );
}

/** Final standings podium: third, second and first rise in turn; VICTORY on every winner. */
export function Podium({ steps, play }: { steps: readonly PodiumStep[]; play: boolean }) {
  // Rise order: third first, winner last.
  const rise = (place: number) => (3 - place) * 500;
  return (
    <ol className={`podium${play ? ' podium--play' : ''}`} aria-label="Podium">
      {steps.map((s) => (
        <li
          key={s.place}
          className={`podium__step podium__step--${s.place}`}
          style={{ ['--rise-delay' as string]: `${rise(s.place)}ms`, ['--stamp-delay' as string]: `${rise(s.place) + 600}ms` }}
        >
          <span className="podium__place">{s.place === 1 ? '1st' : s.place === 2 ? '2nd' : '3rd'}</span>
          <span className="podium__calls">{s.callsigns.join(', ')}</span>
          <span className="podium__points">{plural(s.score, 'point')}</span>
          {s.place === 1 ? <Stamp text="Victory" tone="amber" /> : null}
        </li>
      ))}
    </ol>
  );
}

/** Club statistics for a finalised month; fields the server left out are not shown. */
export function MonthInNumbers({ s }: { s: MonthSummary }) {
  const rows: [string, string][] = [];
  rows.push(['Players', `${s.players} (average ${plural(Math.round(s.averageScore * 10) / 10, 'point')})`]);
  if (s.squaresNeverPlayed !== null) rows.push(['Squares nobody played', String(s.squaresNeverPlayed)]);
  if (s.mostShot) rows.push(['Most-shot square', `${s.mostShot.square}, by ${plural(s.mostShot.players, 'player')}`]);
  if (s.longestSurvivor)
    rows.push([
      s.longestSurvivor.neverFound ? 'Never found' : 'Survived longest',
      `${s.longestSurvivor.name} (${s.longestSurvivor.squares.join(', ')})${s.longestSurvivor.destroyedAt ? `, destroyed ${shortUtc(s.longestSurvivor.destroyedAt)}` : ''}`,
    ]);
  if (s.firstHit) rows.push(['First hit', `${s.firstHit.callsign}, ${shortUtc(s.firstHit.at)}${s.firstHit.square ? ` in ${s.firstHit.square}` : ''}`]);
  if (s.fleetDestroyed) rows.push(['Fleet destroyed', `${shortUtc(s.fleetDestroyed.at)} by ${s.fleetDestroyed.by.join(', ')}`]);
  return (
    <section className="numbers" aria-label="Month in numbers">
      <h2 className="h4">Month in numbers</h2>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The fleet check as a sealed envelope: verified, or could not verify with the reason. */
export function VerifyMoment({
  result,
  committedAt,
  play,
}: {
  result: { ok: true } | { ok: false; reason: string } | null;
  committedAt: string;
  play: boolean;
}) {
  const failed = result !== null && !result.ok;
  return (
    <div className={`verify${failed ? ' verify--failed' : ''}${play && result?.ok ? ' verify--play' : ''}`}>
      <svg className="verify__seal" viewBox="0 0 44 34" aria-hidden="true" focusable="false">
        <rect x="1" y="6" width="42" height="27" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
        <path className="verify__flap" d="M1 7 L22 22 L43 7" fill="none" stroke="currentColor" strokeWidth="2" />
        {result?.ok ? <path d="M15 24l5 5 9-11" fill="none" stroke="currentColor" strokeWidth="3" /> : null}
        {failed ? <path d="M16 18l12 12M28 18l-12 12" fill="none" stroke="currentColor" strokeWidth="3" /> : null}
      </svg>
      <p className="verify__text" role="status">
        {result === null
          ? 'Verifying the fleet…'
          : result.ok
            ? `Fleet verified: matches the commitment published on ${dayMonth(committedAt)} ${new Date(committedAt).getUTCFullYear()}.`
            : `Could not verify the fleet: ${result.reason}`}
      </p>
    </div>
  );
}

/** What comes next: the following month and its notable options. */
export function NextBattleLine({ next }: { next: NextBattle }) {
  return (
    <section className="nextbattle" aria-label="Next battle">
      <h2 className="h4">Next battle</h2>
      <p>
        {next.text} Board: {next.board}.
        {next.options.length ? (
          <>
            {' '}
            Options:{' '}
            {next.options.map((o, i) => (
              <span key={o.name}>
                {i ? ', ' : ''}
                <Link to={`/options#${o.anchor}`}>{o.name}</Link>
              </span>
            ))}
            .
          </>
        ) : null}
      </p>
    </section>
  );
}

/** A stencilled rubber stamp. Visual only: the moment's text line carries its words. */
export function Stamp({
  text,
  sub,
  tone = 'red',
  className,
  style,
}: {
  text: string;
  sub?: string;
  tone?: 'red' | 'amber' | 'olive';
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span className={`stamp stamp--${tone}${className ? ` ${className}` : ''}`} style={style} aria-hidden="true">
      <span className="stamp__text">{text}</span>
      {sub ? <span className="stamp__sub">{sub}</span> : null}
    </span>
  );
}
