/**
 * Battle board: an accessible grid of cell buttons layered over a georeferenced SVG map.
 * Projection: equirectangular with standard parallel 60° (x = lon·cos60°, y = −lat), so each
 * 2°×1° Maidenhead square is drawn as a square and the grid aligns exactly with the map
 * (ADR-0010). State is conveyed by symbol + text, never colour alone.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { SquareActivityPanel } from './Activity.js';
import { HeatLegend, LiveStatusLine, useLiveActivity, useLivePreference } from './LiveActivity.js';
import { describeBands, describeModes, type BoardCell, type FogHandicap, type FogMode, type PublicGameRules } from '@war-machines/shared';
import { HandicapBadge } from './HandicapBadge.js';
import { heatLevel } from '../lib/live-spots.js';
import { cellBounds, cellLabel, cellSquare, columnLabel } from '@war-machines/game-engine';
import { MachineIcon } from './Art.js';
import { utc } from '../lib/format.js';
import type { FreshCell } from '../lib/seen-board.js';
import { dayMonth, usePrefersReducedMotion } from '../lib/moments.js';

interface GeoData {
  regionId: string;
  countries: { id: string; name: string; path: string; label?: [number, number] }[];
  lakes: string[];
}

const geoModules = import.meta.glob<GeoData>('../geo/*.json', { import: 'default' });
const X_SCALE = 0.5; // cos(60°)
// Countries too small for a readable label at board scale (they are still drawn).
const TINY = new Set(['MCO', 'SMR', 'LIE', 'AND', 'VAT', 'LUX', 'GGY', 'JEY', 'IMN']);

export const STATE_TEXT: Record<BoardCell['state'], string> = {
  unplayed: 'Not yet targeted',
  miss: 'Miss',
  hit: 'Hit',
  destroyed: 'Destroyed',
  fired: 'Fired',
};

export function emptyCells(rules: PublicGameRules): BoardCell[] {
  const n = rules.region.cols * rules.region.rows;
  return Array.from({ length: n }, (_, index) => ({
    index,
    label: cellLabel(index, rules.region),
    square: cellSquare(index, rules.region),
    state: 'unplayed' as const,
    // No mask while fog is in force (spec 017): no square is shown as blocked.
    blocked: rules.mask ? rules.mask.cells[index] !== '1' : false,
  }));
}

/** The region's map, loaded on demand. `null`: none, and nothing is requested (fog, spec 017). */
function useGeo(regionId: string | null): GeoData | null {
  const [geo, setGeo] = useState<GeoData | null>(null);
  useEffect(() => {
    const loader = regionId === null ? undefined : geoModules[`../geo/${regionId}.json`];
    if (!loader) {
      setGeo(null);
      return;
    }
    let alive = true;
    void loader().then((g) => alive && setGeo(g));
    return () => {
      alive = false;
    };
  }, [regionId]);
  return geo;
}

function cellDescription(c: BoardCell, heard?: number): string {
  const parts = [`${c.label}, square ${c.square}: ${STATE_TEXT[c.state]}`];
  if (c.machineName) parts.push(c.machineName);
  if (c.blocked) parts.push('machines cannot deploy here');
  if (c.damage && c.state === 'hit') parts.push(`damaged: ${c.damage.hits} of ${c.damage.needed} hits`);
  if (c.shotBy) parts.push(`shot by contact with ${c.shotBy}`);
  if (c.hitBy) parts.push(`hit by ${c.hitBy.join(', ')}`);
  else if (c.claimedBy) parts.push(`hit by ${c.claimedBy}`);
  if (heard !== undefined) parts.push(`${heard} station${heard === 1 ? '' : 's'} heard live in the last 15 minutes`);
  return parts.join(', ');
}

export interface BoardProps {
  rules: PublicGameRules;
  cells: BoardCell[];
  caption: string;
  /** Show the geographic layer initially. */
  initialGeo?: boolean;
  compact?: boolean;
  /** Show recent PSKReporter activity in a selected square (current game only). */
  activity?: boolean;
  /** Offer the live heatmap from the PSKReporter feed (current game only, ADR-0017). */
  live?: boolean;
  /** Squares that changed since the viewer last looked: they play in once (see seen-board.ts). */
  fresh?: ReadonlyMap<number, FreshCell>;
  /** Changes on every replay, so the squares in `fresh` are redrawn and play in again. */
  freshRun?: number;
  /** Offers a Replay button in the caption (hidden with a reduced-motion preference). */
  onReplay?: () => void;
  /**
   * Machine outlines drawn over the board (the end-of-month reveal, spec 014). Each fades in after
   * its delay; with reduced motion they are simply shown. Purely visual: cells keep their own text.
   */
  outlines?: readonly BoardOutline[];
  /** Changes on every replay of the outlines, so they are redrawn and play in again. */
  outlinesRun?: number;
  /** The outlines play in (at their delays); otherwise they are simply shown. */
  outlinesPlay?: boolean;
  /** Dim squares nobody targeted (the fleet is destroyed, spec 014). */
  dimUnplayed?: boolean;
  /** Drawn over the board, centred (a stamp such as ALL TARGETS DESTROYED). Visual only. */
  stamp?: ReactNode;
  /**
   * Controls for a moment that plays on the board (Skip, Show again: see MomentButtons), shown in
   * the caption above the grid so they sit by what they control, not under a tall board.
   */
  momentControls?: ReactNode;
  /**
   * Fog in force (spec 017): no map is loaded, nothing says which squares are deployable, and
   * drifting fog covers the squares. `clearsAt` is when the results become final.
   */
  fog?: { mode: FogMode; clearsAt: string } | null;
  /**
   * The month was played in fog that has now cleared (spec 017): on each page load the fog lifts
   * off the board before the replay, and a line says so.
   */
  fogLift?: { mode: FogMode; gameId: string; handicap?: FogHandicap | null } | null;
  /**
   * The viewer's fog handicap (spec 018): named in the status line when it decides the fog's
   * strength, and shown as a badge by the caption.
   */
  handicap?: FogHandicap | null;
}

/** How much of the board must be on screen before a cleared fog lifts off it. */
const LIFT_VISIBLE_RATIO = 0.4;

/**
 * How long one layer of fog takes to lift; each further layer starts 0.75 s later. Keep in step
 * with `fog-lift` in styles.css. The board's replay starts halfway through, as the fog thins.
 */
export const FOG_LIFT_MS = 8_000;
export const FOG_REPLAY_AFTER_MS = FOG_LIFT_MS / 2;

const FOG_RANK = { fog: 1, thick: 2 } as const;

/**
 * The line above a fogged board: everything the fog hides, in words (spec 017). With a fog handicap
 * (spec 018) stronger than the month's own fog, the line is about the handicap; otherwise the
 * month's line says the player also has one.
 */
/** The line under a board whose fog has just lifted (spec 017), naming the handicap when it was the only fog (spec 018). */
export function fogClearedText(mode: FogMode, handicap: FogHandicap | null): string {
  const what = mode === 'thick' ? 'Here is what really happened.' : 'Here is what you hit.';
  if (handicap) return `Your ${handicap === 'thick' ? 'thick fog' : 'fog'} handicap has cleared. ${what}`;
  return `The fog has cleared. ${what}`;
}

export function fogStatusText(mode: FogMode, clearsAt: string, handicap: FogHandicap | null = null, monthFog: FogMode | null = null): string {
  const date = dayMonth(clearsAt);
  if (handicap && FOG_RANK[handicap] > (monthFog ? FOG_RANK[monthFog] : 0))
    return handicap === 'thick'
      ? `You are playing under a thick fog handicap: the map, the deployable squares and all your results are hidden until the results are final on ${date}.`
      : `You are playing under a fog handicap: the map and the deployable squares are hidden from you until the results are final on ${date}.`;
  const line =
    mode === 'thick'
      ? `Thick fog: the map, the deployable squares and all results are hidden until the results are final on ${date}.`
      : `Fog: the map and the deployable squares are hidden until the results are final on ${date}.`;
  return handicap ? `${line} You also have a ${handicap === 'thick' ? 'thick fog' : 'fog'} handicap.` : line;
}

/**
 * Drifting layers of mist; decorative only (the status line says what is hidden). `onLifted`: the
 * layers are lifting off the board (`fog-lift`), and this is called when the last one has gone.
 */
function FogLayers({ mode, onLifted }: { mode: FogMode; onLifted?: () => void }) {
  const layers = mode === 'thick' ? ['a', 'b', 'c'] : ['a', 'b'];
  return (
    <>
      {layers.map((l, i) => (
        <div
          key={l}
          className={`fog fog--${l}`}
          aria-hidden="true"
          onAnimationEnd={i === layers.length - 1 && onLifted ? (e) => e.animationName === 'fog-lift' && onLifted() : undefined}
        />
      ))}
    </>
  );
}

export interface BoardOutline {
  ordinal: number;
  cells: readonly number[];
  /** When it appears, in ms after the reveal starts. */
  delay: number;
}

/** Once listening this long, a square whose heat rises gets a radar ping (earlier, everything is rising). */
const PING_AFTER_MS = 2 * 60_000;

/**
 * Squares whose heat level just rose to 2 or more, each with a counter that changes on every rise so
 * the ping element is replaced and its one-off animation plays again.
 */
function useHeatPings(levels: readonly number[] | null, settled: boolean): ReadonlyMap<number, number> {
  const prev = useRef<readonly number[] | null>(null);
  const [pings, setPings] = useState<ReadonlyMap<number, number>>(() => new Map());
  useEffect(() => {
    const before = prev.current;
    prev.current = levels;
    if (!levels || !before || before.length !== levels.length || !settled) return;
    const rose = levels.flatMap((l, i) => (l >= 2 && l > before[i]! ? [i] : []));
    if (!rose.length) return;
    setPings((p) => {
      const next = new Map(p);
      for (const i of rose) next.set(i, (p.get(i) ?? 0) + 1);
      return next;
    });
  }, [levels, settled]);
  return pings;
}

/** What the month counts, for the live status line, or null when everything counts. */
function liveFilterText(rules: PublicGameRules): string | null {
  const parts: string[] = [];
  if (rules.bands !== undefined && rules.bands !== 'all') parts.push(describeBands(rules));
  if (rules.modes !== 'all') parts.push(describeModes(rules));
  return parts.length ? `${parts.join(', ')} only, as this month counts` : null;
}

export function Board({
  rules,
  cells,
  caption,
  initialGeo = true,
  compact = false,
  activity = false,
  live = false,
  fresh,
  freshRun = 0,
  onReplay,
  outlines,
  outlinesRun = 0,
  outlinesPlay = false,
  dimUnplayed = false,
  stamp,
  momentControls,
  fog = null,
  fogLift = null,
  handicap = null,
}: BoardProps) {
  const reducedMotion = usePrefersReducedMotion();
  // Decided once per page view (not remembered between visits): the lift plays on every page load.
  const [lift] = useState(() => fogLift ?? null);
  const [liftDone, setLiftDone] = useState(false);
  const lifting = lift !== null && !reducedMotion && !liftDone;
  const liftDelay = lift !== null && !reducedMotion ? FOG_REPLAY_AFTER_MS : 0;
  // The fog stays on the board until it is on screen, then lifts (a history page may open with the
  // board below the fold). Without IntersectionObserver (old browsers, tests) it lifts at once.
  const figureRef = useRef<HTMLElement>(null);
  const [liftInView, setLiftInView] = useState(false);
  useEffect(() => {
    if (!lifting || liftInView) return;
    const el = figureRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setLiftInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting && e.intersectionRatio >= LIFT_VISIBLE_RATIO)) {
          setLiftInView(true);
          observer.disconnect();
        }
      },
      { threshold: [0, LIFT_VISIBLE_RATIO, 1] },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [lifting, liftInView]);
  const { cols, rows, west, north } = rules.region;
  // Fog: the map would show where the land is, so it is not even requested.
  const geo = useGeo(fog ? null : rules.region.id);
  const [showGeo, setShowGeo] = useState(initialGeo);
  const [focus, setFocus] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const byIndex = useMemo(() => new Map(cells.map((c) => [c.index, c])), [cells]);
  const [liveOn, setLiveOn] = useLivePreference();
  // Only squares where machines can be: activity at sea is no help in the hunt.
  const liveSquares = useMemo(() => cells.filter((c) => !c.blocked).map((c) => c.square), [cells]);
  const snap = useLiveActivity(live && liveOn, liveSquares, { modes: rules.modes ?? ['FT8'], bands: rules.bands });
  const heardIn = (square: string): number | undefined => (snap ? (snap.squares.get(square)?.stations ?? 0) : undefined);
  // Glow only behind squares not yet targeted: on a miss, hit, destroyed or claimed square the state
  // matters more than the activity, and the glow would muddy its colour. The count stays in the cell.
  const heatLevels = useMemo(
    () => (snap ? cells.map((c) => (c.state === 'unplayed' && !c.claimedBy ? heatLevel(snap.squares.get(c.square)?.stations ?? 0) : 0)) : null),
    [snap, cells],
  );
  const pings = useHeatPings(heatLevels, snap?.status === 'live' && snap.since !== null && Date.now() - snap.since >= PING_AFTER_MS);

  const move = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const r = Math.floor(index / cols);
    const c = index % cols;
    let next: number;
    if (e.key === 'ArrowRight') next = r * cols + Math.min(cols - 1, c + 1);
    else if (e.key === 'ArrowLeft') next = r * cols + Math.max(0, c - 1);
    else if (e.key === 'ArrowDown') next = Math.min(rows - 1, r + 1) * cols + c;
    else if (e.key === 'ArrowUp') next = Math.max(0, r - 1) * cols + c;
    else if (e.key === 'Home') next = r * cols;
    else if (e.key === 'End') next = r * cols + cols - 1;
    else if (e.key === 'Escape') {
      setSelected(null);
      return;
    } else return;
    e.preventDefault();
    setFocus(next);
    refs.current[next]?.focus();
  };

  const sel = selected === null ? null : (byIndex.get(selected) ?? null);
  const selBounds = selected === null ? null : cellBounds(selected, rules.region);
  const viewBox = `${west * X_SCALE} ${-north} ${cols} ${rows}`;

  return (
    <figure
      ref={figureRef}
      className={`board${compact ? ' board--compact' : ''}${dimUnplayed ? ' board--dim' : ''}${fog ? ` board--fog${fog.mode === 'thick' ? ' board--thick-fog' : ''}` : ''}${lifting ? ` board--fog-lift${liftInView ? ' board--fog-clearing' : ''}${lift.mode === 'thick' ? ' board--thick-fog' : ''}` : ''}`}
    >
      <figcaption className="board__caption">
        <span>
          {caption}
          {handicap ? <HandicapBadge handicap={handicap} /> : null}
        </span>
        <span className="board__controls">
          {geo ? (
            <label className="toggle">
              <input type="checkbox" checked={showGeo} onChange={(e) => setShowGeo(e.target.checked)} />
              <span>Map layer</span>
            </label>
          ) : null}
          {live ? (
            <label className="toggle">
              <input type="checkbox" checked={liveOn} onChange={(e) => setLiveOn(e.target.checked)} />
              <span>Live heatmap</span>
            </label>
          ) : null}
          {onReplay && !reducedMotion ? (
            <button type="button" className="board__replay" onClick={onReplay}>
              Replay
            </button>
          ) : null}
          {momentControls}
        </span>
      </figcaption>
      {fog ? (
        <p className="board__fog-status" role="status">
          {fogStatusText(fog.mode, fog.clearsAt, handicap, rules.fog ?? null)}
        </p>
      ) : null}
      {lift ? (
        <p className="board__fog-status" role="status">
          {fogClearedText(lift.mode, lift.handicap ?? null)}
        </p>
      ) : null}
      {snap ? <LiveStatusLine snap={snap} filterText={liveFilterText(rules)} /> : null}
      <div className="board__frame" style={{ ['--cols' as string]: cols, ['--rows' as string]: rows }}>
        <div className="board__collabels" aria-hidden="true">
          {Array.from({ length: cols }, (_, c) => (
            <span key={c}>{columnLabel(c)}</span>
          ))}
        </div>
        <div className="board__rowlabels" aria-hidden="true">
          {Array.from({ length: rows }, (_, r) => (
            <span key={r}>{r + 1}</span>
          ))}
        </div>
        <div className="board__surface">
          <svg className="board__map" viewBox={viewBox} preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <rect x={west * X_SCALE} y={-north} width={cols} height={rows} className="map-sea" />
            {showGeo && geo ? (
              <>
                <g transform={`scale(${X_SCALE} 1)`}>
                  {geo.countries.map((c) => (
                    <path key={c.id} d={c.path} className="map-land" vectorEffect="non-scaling-stroke" />
                  ))}
                  {geo.lakes.map((d, i) => (
                    <path key={i} d={d} className="map-lake" vectorEffect="non-scaling-stroke" />
                  ))}
                </g>
                {compact
                  ? null
                  : geo.countries
                      .filter((c) => c.label && !TINY.has(c.id))
                      .map((c) => (
                        <text key={c.id} x={c.label![0] * X_SCALE} y={c.label![1]} className="map-label" textAnchor="middle">
                          {c.name}
                        </text>
                      ))}
              </>
            ) : null}
          </svg>
          {heatLevels ? (
            <div className="board__heat" aria-hidden="true">
              {cells.map((c, i) => (
                <span key={c.index} className={`heat--${heatLevels[i]}`}>
                  {pings.has(i) ? <i key={pings.get(i)} className="heat-ping" /> : null}
                </span>
              ))}
            </div>
          ) : null}
          {fog ? <FogLayers mode={fog.mode} /> : lifting ? <FogLayers mode={lift.mode} onLifted={() => setLiftDone(true)} /> : null}
          <div
            className="board__grid"
            role="grid"
            aria-label={`${caption}. ${cols} columns A to ${columnLabel(cols - 1)}, ${rows} rows. Use arrow keys to move and Enter for details.`}
          >
            {Array.from({ length: rows }, (_, r) => (
              <div className="board__row" role="row" key={r}>
                {Array.from({ length: cols }, (_, c) => {
                  const index = r * cols + c;
                  const cell = byIndex.get(index)!;
                  const f = fresh?.get(index);
                  return (
                    <div role="gridcell" key={index} className="board__gridcell">
                      <button
                        // A new key on each replay redraws the square, so its animation starts again.
                        key={f ? `run-${freshRun}` : 'still'}
                        type="button"
                        ref={(el) => {
                          refs.current[index] = el;
                        }}
                        tabIndex={index === focus ? 0 : -1}
                        className={`cell cell--${cell.state}${isDamaged(cell) ? ' cell--damaged' : ''}${cell.claimedBy ? ' cell--claimed' : ''}${cell.blocked ? ' cell--blocked' : ''}${selected === index ? ' cell--selected' : ''}${f ? ` cell--fresh cell--fresh-${f.kind}` : ''}`}
                        style={f ? { ['--fresh-delay' as string]: `${f.delay + liftDelay}ms` } : undefined}
                        aria-label={cellDescription(cell, heardIn(cell.square))}
                        aria-pressed={selected === index}
                        onFocus={() => setFocus(index)}
                        onClick={() => setSelected(selected === index ? null : index)}
                        onKeyDown={(e) => move(e, index)}
                      >
                        <CellSymbol cell={cell} />
                        {isDamaged(cell) ? <DamagePips hits={cell.damage!.hits} needed={cell.damage!.needed} /> : null}
                        <span className="cell__locator" aria-hidden="true">
                          {cell.square}
                        </span>
                        {snap && (heardIn(cell.square) ?? 0) > 0 ? (
                          <span className="cell__heard" aria-hidden="true">
                            {heardIn(cell.square)}
                          </span>
                        ) : null}
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          {outlines?.length ? (
            <svg
              className={`board__outlines${outlinesPlay ? ' board__outlines--play' : ''}`}
              viewBox={`0 0 ${cols} ${rows}`}
              preserveAspectRatio="none"
              aria-hidden="true"
              focusable="false"
            >
              {outlines.map((o) => {
                const box = outlineBox(o.cells, cols);
                return (
                  <rect
                    key={`${o.ordinal}-${outlinesRun}`}
                    className="board__outline"
                    x={box.x + 0.06}
                    y={box.y + 0.06}
                    width={box.w - 0.12}
                    height={box.h - 0.12}
                    rx={0.12}
                    vectorEffect="non-scaling-stroke"
                    style={{ ['--outline-delay' as string]: `${o.delay}ms` }}
                  />
                );
              })}
            </svg>
          ) : null}
          {stamp ? (
            <div className="board__stamp" aria-hidden="true">
              {stamp}
            </div>
          ) : null}
        </div>
      </div>
      {snap ? <HeatLegend /> : null}
      <div className="board__details" aria-live="polite">
        {sel && selBounds ? (
          <dl className="details">
            <div>
              <dt>Cell</dt>
              <dd>
                {sel.label} · <span className="mono">{sel.square}</span>
              </dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                {STATE_TEXT[sel.state]}
                {sel.machineName ? ` - ${sel.machineName}` : ''}
              </dd>
            </div>
            <div>
              <dt>Bounds</dt>
              <dd className="mono">
                {selBounds.west}°…{selBounds.east}°E, {selBounds.south}°…{selBounds.north}°N
              </dd>
            </div>
            {fog ? null : (
              <div>
                <dt>Deployment</dt>
                <dd>{sel.blocked ? 'Blocked - mostly sea; machines are never placed here' : 'Eligible for machines'}</dd>
              </div>
            )}
            {sel.shotBy ? (
              <div>
                <dt>Shot</dt>
                <dd>
                  QSO with <span className="mono">{sel.shotBy}</span> at {utc(sel.shotAt)}
                </dd>
              </div>
            ) : null}
            {sel.damage && sel.state === 'hit' ? (
              <div>
                <dt>Damage</dt>
                <dd>
                  {sel.damage.hits} of {sel.damage.needed} hits
                  {sel.damage.hits < sel.damage.needed ? ` - needs ${sel.damage.needed - sel.damage.hits} more` : ' - knocked out'}
                </dd>
              </div>
            ) : null}
            {sel.hitBy ? (
              <div>
                <dt>Hit by</dt>
                <dd className="mono">{sel.hitBy.join(', ')}</dd>
              </div>
            ) : sel.claimedBy ? (
              <div>
                <dt>Hit by</dt>
                <dd>
                  <span className="mono">{sel.claimedBy}</span>
                  {sel.claimedAt ? ` at ${utc(sel.claimedAt)}` : ''}
                </dd>
              </div>
            ) : null}
            {activity || snap ? (
              <SquareActivityPanel square={sel.square} live={snap ? { square: snap.squares.get(sel.square), status: snap.status } : undefined} />
            ) : null}
          </dl>
        ) : (
          <p className="muted small">Select a square (click, or arrow keys + Enter) to see its locator, bounds and history.</p>
        )}
      </div>
    </figure>
  );
}

/**
 * Damage on an armoured square: one dot per hit needed, filled for each hit taken (e.g. ●○ is 1 of
 * 2). Dots rather than "1/2" text: they stay readable in phone-sized squares without covering the
 * hit symbol. Screen readers get the numbers from the cell's description instead.
 */
function DamagePips({ hits, needed }: { hits: number; needed: number }) {
  return (
    <span className="cell__damage" aria-hidden="true">
      {Array.from({ length: needed }, (_, i) => (
        <i key={i} className={`cell__pip${i < hits ? ' cell__pip--on' : ''}`} />
      ))}
    </span>
  );
}

/** The rectangle (in cells) covering a machine's squares. */
function outlineBox(cells: readonly number[], cols: number): { x: number; y: number; w: number; h: number } {
  const xs = cells.map((c) => c % cols);
  const ys = cells.map((c) => Math.floor(c / cols));
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1 };
}

/** An armoured machine square that has been hit but still needs more hits. */
function isDamaged(c: BoardCell): boolean {
  return c.state === 'hit' && c.damage !== undefined && c.damage.hits < c.damage.needed;
}

/** 12-point explosion burst with uneven spikes, centred in a 20x20 box. */
const BURST =
  'M10 0.4L11.1 5.9L13.7 3.6L13 7L17.8 5.5L14.1 8.9L17.8 10L14.1 11.1L18.5 14.9L13 13L13.6 16.2L11.1 14.1L10 19.2L8.9 14.1L6 16.9L7 13L1.7 14.8L5.9 11.1L2.6 10L5.9 8.9L2.2 5.5L7 7L6.2 3.4L8.9 5.9Z';

function CellSymbol({ cell }: { cell: BoardCell }) {
  if (cell.state === 'destroyed') return <MachineIcon type={cell.machineType ?? 'tank'} size={22} />;
  // Hit: an explosion burst with a pale core. Miss: a thin X. Shapes differ, not just colours.
  if (cell.state === 'hit')
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true" className="sym sym--burst">
        <path d={BURST} fill="currentColor" stroke="none" />
        <circle cx="10" cy="10" r="2.6" fill="#fff3c4" stroke="none" />
      </svg>
    );
  // Thick fog (spec 017): a crosshair ring, a shape unlike miss and hit; the result is hidden.
  if (cell.state === 'fired')
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true" className="sym sym--fired">
        <circle cx="10" cy="10" r="5.5" />
        <path d="M10 2v4M10 14v4M2 10h4M14 10h4" />
      </svg>
    );
  if (cell.state === 'miss')
    return (
      <svg viewBox="0 0 20 20" aria-hidden="true" className="sym sym--miss">
        <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />
      </svg>
    );
  return null;
}

/**
 * Board key. `shared`: the month uses shared or team hits, so other players' hits are shown too.
 * `armour` above 1: machine squares need several hits, so damaged squares are explained.
 */
export function Legend({ shared = false, armour = 1, fog = null }: { shared?: boolean; armour?: number; fog?: FogMode | null }) {
  if (fog === 'thick')
    return (
      <ul className="legend" aria-label="Board legend">
        <li>
          <span className="cell cell--unplayed legend__swatch" aria-hidden="true" /> Not targeted
        </li>
        <li>
          <span className="cell cell--fired legend__swatch" aria-hidden="true">
            <CellSymbol cell={{ index: 0, label: '', square: '', state: 'fired', blocked: false }} />
          </span>{' '}
          Fired - result hidden until the fog clears
        </li>
      </ul>
    );
  return (
    <ul className="legend" aria-label="Board legend">
      <li>
        <span className="cell cell--unplayed legend__swatch" aria-hidden="true" /> Not targeted
      </li>
      <li>
        <span className="cell cell--miss legend__swatch" aria-hidden="true">
          <CellSymbol cell={{ index: 0, label: '', square: '', state: 'miss', blocked: false }} />
        </span>{' '}
        Miss
      </li>
      <li>
        <span className="cell cell--hit legend__swatch" aria-hidden="true">
          <CellSymbol cell={{ index: 0, label: '', square: '', state: 'hit', blocked: false }} />
        </span>{' '}
        Hit
      </li>
      {armour > 1 ? (
        <li>
          <span className="cell cell--hit cell--damaged legend__swatch" aria-hidden="true">
            <CellSymbol cell={{ index: 0, label: '', square: '', state: 'hit', blocked: false }} />
            <DamagePips hits={1} needed={armour} />
          </span>{' '}
          Damaged: needs {armour} hits
        </li>
      ) : null}
      {shared ? (
        <li>
          <span className="cell cell--hit cell--claimed legend__swatch" aria-hidden="true">
            <CellSymbol cell={{ index: 0, label: '', square: '', state: 'hit', blocked: false }} />
          </span>{' '}
          Hit by another player
        </li>
      ) : null}
      <li>
        <span className="cell cell--destroyed legend__swatch" aria-hidden="true">
          <MachineIcon type="tank" size={18} />
        </span>{' '}
        Destroyed machine
      </li>
      {fog ? null : (
        <li>
          <span className="cell cell--unplayed cell--blocked legend__swatch" aria-hidden="true" /> Blocked (sea)
        </li>
      )}
    </ul>
  );
}
