import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type {
  FleetRevealResponse,
  FogHandicap,
  GameDetail,
  GameRules,
  GameSummary,
  LeaderboardResponse,
  MonthSummary,
  PlayerGameState,
  PublicPlayerBoard,
} from '@war-machines/shared';
import { certificatePath, earlyEndAt, nextMonthGameId } from '@war-machines/shared';
import { revealedBoard } from '@war-machines/game-engine';
import { checkFleet } from '../lib/fleet-check.js';
import { boardFog, boardFogLift, withMask } from '../lib/rules.js';
import { ApiClientError, errorText, get } from '../lib/api.js';
import { useApp } from '../lib/app-state.js';
import { ACHIEVEMENT_LABELS, plural, utc } from '../lib/format.js';
import { Link, useRouter } from '../lib/router.js';
import { Board, Legend } from '../components/Board.js';
import { HandicapBadge } from '../components/HandicapBadge.js';
import { NextMonthRules, ReplacementNote, RulesChangedNotice, RulesSummary } from '../components/Rules.js';
import { MachineIcon } from '../components/Art.js';
import { ColumnHeader, Explained, InfoTip } from '../components/InfoTip.js';
import { UploadFlow } from '../features/upload/UploadFlow.js';
import { freshSince, freshSummary, useFreshSince, type FreshSince } from '../lib/seen-board.js';
import { loadSeen, NONE_SEEN, useSeenMoments, type MomentId } from '../lib/seen-moments.js';
import {
  ammo,
  ammoMessage,
  boardMoments,
  countdown,
  debrief,
  dayMonth,
  fleetDestroyedMessage,
  historyMoments,
  honourRoll,
  nextBattle,
  nudge,
  podium,
  replayLength,
  revealCaptions,
  shortUtc,
  useMomentSequence,
  useNow,
} from '../lib/moments.js';
import {
  AmmoCounter,
  CeaseFire,
  DebriefCard,
  HonourRollCard,
  MomentButtons,
  MomentFrame,
  MonthInNumbers,
  NextBattleLine,
  Podium,
  RadarSweep,
  Stamp,
  VerifyMoment,
} from '../components/Moments.js';

function useFetch<T>(path: string | null, deps: unknown[] = []): { data: T | null; error: unknown; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    const ac = new AbortController();
    setLoading(true);
    get<T>(path, ac.signal).then(
      (d) => {
        setData(d);
        setError(null);
        setLoading(false);
      },
      (e: unknown) => {
        if ((e as Error).name === 'AbortError') return;
        setError(e);
        setLoading(false);
      },
    );
    return () => ac.abort();
  }, [path, tick, ...deps]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}

function Loading({ what }: { what: string }) {
  return (
    <p className="muted" role="status">
      Loading {what}…
    </p>
  );
}

function ErrorNote({ error }: { error: unknown }) {
  return (
    <p className="notice notice--error" role="alert">
      {errorText(error)}
    </p>
  );
}

function RequireSignIn({ next }: { next: string }) {
  return (
    <section className="narrow">
      <h1 tabIndex={-1}>Sign in required</h1>
      <p>
        <Link to={`/signin?next=${encodeURIComponent(next)}`}>Sign in with your callsign and key</Link>, or <Link to="/join">join with your first log</Link>.
      </p>
    </section>
  );
}

export function UploadPage() {
  const { principal, currentGame } = useApp();
  if (!principal) return <RequireSignIn next="/upload" />;
  return (
    <section className="narrow">
      <h1 tabIndex={-1}>Upload a log</h1>
      <p>
        Upload your whole log or just the latest part, as often as you like. Contacts already received are recognised and never counted twice; QSOs are always
        processed in UTC order.
        {currentGame && currentGame.state !== 'completed' ? (
          <>
            {' '}
            Current battle: <strong>{currentGame.name}</strong>.
          </>
        ) : null}
      </p>
      <UploadFlow identity={{ callsign: principal.callsign, aliases: principal.aliases }} submitLabel="Upload contacts" />
    </section>
  );
}

/** The board page's moments are not remembered between page loads (spec 014, as changed). */
const noMomentsStored = (): void => {};

/** Shown in place of a number thick fog withholds (spec 017). */
export const HIDDEN_IN_FOG = 'Hidden in the fog';

/**
 * The score tip's sentence while the player's results are hidden (spec 017 thick fog, spec 018 thick
 * fog handicap): it names the handicap when the handicap, not the month, hides them.
 */
export function thickFogScoreText(game: Pick<GameDetail, 'fog' | 'rules'>, handicap: FogHandicap | null): string {
  if (game.fog !== 'thick') return '';
  return handicap === 'thick' && game.rules.fog !== 'thick'
    ? ' You are playing under a thick fog handicap: your points, hits and rank are revealed when the results are final.'
    : ' This month is in thick fog: your points, hits and rank are revealed when the results are final.';
}

/** `value` null: withheld by thick fog. */
function Counter({ label, value, hint, info }: { label: string; value: number | string | null; hint?: string; info?: ReactNode }) {
  return (
    <div className="counter">
      <dt>
        {label}
        {info ? <InfoTip label={label}>{info}</InfoTip> : null}
      </dt>
      <dd>
        {value === null ? <span className="counter__fogged">{HIDDEN_IN_FOG}</span> : value}
        {hint ? <span className="counter__hint">{hint}</span> : null}
      </dd>
    </div>
  );
}

export function MyBoard() {
  const { principal, config } = useApp();
  const { search, navigate } = useRouter();
  const gameId = search.get('game') ?? config?.currentGameId ?? null;
  const { data, error, loading } = useFetch<PlayerGameState>(principal && gameId ? `/me/games/${gameId}` : null);
  // Hidden-fleet months (ADR-0021): the server sends no fleet until the month is final.
  const fleetHidden = !!data?.game.rules.hideFleet && data.game.rules.fleet.length === 0;
  const fresh = useFreshSince(principal?.callsign ?? '', principal ? (data?.game.id ?? null) : null, data?.cells ?? null, data?.fleetStatus ?? null);
  const freshText = fresh ? freshSummary(fresh) : null;
  // A replay asked for by the player: the whole board, or just what was new. It belongs to the board
  // it was made from, so a reload of the data drops it.
  const [replay, setReplay] = useState<{ fresh: FreshSince; cells: unknown; run: number } | null>(null);
  const shown = replay && replay.cells === data?.cells ? replay : null;
  const play = (f: FreshSince) => data && setReplay((r) => ({ fresh: f, cells: data.cells, run: (r?.run ?? 0) + 1 }));
  const activeFresh = shown?.fresh ?? fresh;
  // End-of-game moments (spec 014): they play after the board's own replay, once per page load.
  const callsign = principal?.callsign ?? null;
  const moments = useSeenMoments(callsign, data?.game.id ?? null);
  const specs = useMemo(() => (data ? boardMoments(data) : []), [data]);
  const seq = useMomentSequence(specs, {
    seen: NONE_SEEN,
    onSeen: noMomentsStored,
    startAfterMs: replayLength(fresh),
    key: data ? `${data.game.id}:${data.recalculatedAt ?? ''}` : null,
  });
  const due = (id: MomentId) => specs.some((s) => s.id === id) && seq.phase(id) !== 'waiting';
  const ammoNow = data ? ammo(data.counters.consumedQsos, data.game.rules.qsoAllowance, moments.lastUsed) : null;
  const { saveLastUsed } = moments;
  useEffect(() => {
    if (data) saveLastUsed(data.counters.consumedQsos);
  }, [data, saveLastUsed]);
  const now = useNow(60_000, data?.game.state === 'closed');
  // The previous game's results became final (last month's, or the game this one replaced, spec 015):
  // point to its debrief until it has been seen here.
  const prevId = config?.previousGameId ?? null;
  const prev = useFetch<PlayerGameState>(principal && prevId && gameId === config?.currentGameId ? `/me/games/${prevId}` : null);
  const prevFinal =
    prev.data && prev.data.game.state === 'completed' && prev.data.rank !== null && !loadSeen(callsign, prev.data.game.id).seen.has('debrief')
      ? prev.data.game
      : null;
  if (!principal) return <RequireSignIn next="/board" />;
  const fdPhase = seq.phase('fleetDestroyed');
  return (
    <section>
      <div className="pagehead">
        <h1 tabIndex={-1}>My battle board</h1>
        {config && config.openGames.length > 1 ? (
          <label>
            Month{' '}
            <select value={gameId ?? ''} onChange={(e) => navigate(`/board?game=${e.target.value}`)}>
              {config.openGames.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.id}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {loading && !data ? <Loading what="your board" /> : null}
      {error ? <ErrorNote error={error} /> : null}
      {prevFinal ? (
        <p className="notice notice--ok">
          {prevFinal.name}&apos;s results are final: <Link to={`/history/${prevFinal.id}`}>see your debrief</Link>.
        </p>
      ) : null}
      {data ? <ReplacementNote game={data.game} /> : null}
      {data ? <RulesChangedNotice game={data.game} /> : null}
      {data && data.game.state === 'closed' ? (
        <CeaseFire
          month={data.game.name.split(' ')[0] ?? data.game.name}
          closesAt={data.game.submissionClosesAt}
          left={countdown(data.game.submissionClosesAt, now)}
          nudgeText={nudge(data, now)}
        />
      ) : null}
      {freshText ? (
        <p className="notice notice--ok" role="status">
          {freshText}{' '}
          <button type="button" className="linkbtn board__replay-link" onClick={() => fresh && play(fresh)}>
            Show again
          </button>
        </p>
      ) : null}
      {data ? (
        <div className="boardpage">
          <div className="boardpage__main">
            <Board
              rules={data.game.rules}
              cells={data.cells}
              caption={`${principal.callsign} · ${data.game.name}`}
              fog={boardFog(data.game)}
              fogLift={boardFogLift(data.game, data.handicap)}
              handicap={data.handicap}
              activity={!!config?.activityEnabled && data.game.id === config.currentGameId}
              live={!!config?.liveActivityEnabled && data.game.id === config.currentGameId}
              fresh={activeFresh?.cells}
              freshRun={shown?.run ?? 0}
              onReplay={() => play(freshSince(null, data.cells, data.fleetStatus))}
              dimUnplayed={due('fleetDestroyed')}
              momentControls={
                due('fleetDestroyed') ? (
                  <MomentButtons
                    phase={fdPhase}
                    reducedMotion={seq.reducedMotion}
                    onSkip={seq.skipAll}
                    onReplay={() => seq.replay('fleetDestroyed')}
                    replayLabel="Show stamp again"
                  />
                ) : undefined
              }
              stamp={
                due('fleetDestroyed') && data.fleetDestroyedAt ? (
                  <>
                    <RadarSweep key={`sweep-${seq.run('fleetDestroyed')}`} play={fdPhase === 'playing'} />
                    <Stamp
                      key={`stamp-${seq.run('fleetDestroyed')}`}
                      text="All targets destroyed"
                      sub={shortUtc(data.fleetDestroyedAt)}
                      className={fdPhase === 'playing' ? 'stamp--play' : undefined}
                      style={{ ['--stamp-delay' as string]: '1300ms' }}
                    />
                  </>
                ) : undefined
              }
            />
            {due('fleetDestroyed') ? (
              <MomentFrame phase={fdPhase} label="Fleet destroyed" text={fleetDestroyedMessage(data)} reducedMotion={seq.reducedMotion} />
            ) : null}
            {due('honourRoll') ? (
              <MomentFrame phase={seq.phase('honourRoll')} label="The club destroyed the fleet" reducedMotion={seq.reducedMotion} onSkip={seq.skipAll}>
                <HonourRollCard roll={honourRoll(data, principal.callsign)} />
              </MomentFrame>
            ) : null}
            <Legend shared={data.game.rules.hitMode === 'shared' || data.game.rules.hitMode === 'team'} armour={data.game.rules.armour} fog={data.game.fog} />
            <RulesSummary game={data.game} />
            {data.game.id === config?.currentGameId ? <NextMonthRules current={data.game} /> : null}
          </div>
          <aside className="boardpage__side" aria-label="Progress">
            <div className="scorecard infotip-host">
              <p className="scorecard__score">
                {data.counters.score === null ? (
                  <span className="scorecard__value scorecard__value--fogged">{HIDDEN_IN_FOG}</span>
                ) : (
                  <>
                    <span className="scorecard__value">{data.counters.score}</span> points
                  </>
                )}
                <InfoTip label="points">
                  {plural(data.game.rules.scoring.hitPoints, 'point')} for each hit, plus {data.game.rules.scoring.destroyBonus} for each machine you destroy.
                  {thickFogScoreText(data.game, data.handicap)}
                  Your rank is your place among all players this month; scores can still change until the month is finalised.
                </InfoTip>
              </p>
              <p className="muted">
                {data.rank ? `Rank ${data.rank}` : data.game.fog === 'thick' ? `Rank: ${HIDDEN_IN_FOG.toLowerCase()}` : 'Not ranked yet'} ·{' '}
                {data.game.state === 'completed' ? 'final' : data.game.state === 'closed' ? 'grace period' : 'in progress'}
              </p>
              {ammoNow ? (
                <AmmoCounter
                  a={ammoNow}
                  play={!seq.reducedMotion && (moments.lastUsed ?? 0) !== data.counters.consumedQsos}
                  durationMs={Math.max(1200, replayLength(fresh))}
                />
              ) : null}
            </div>
            {due('outOfAmmo') && ammoNow ? (
              <MomentFrame
                phase={seq.phase('outOfAmmo')}
                label="Out of ammunition"
                text={ammoMessage(ammoNow, data.counters.score)}
                reducedMotion={seq.reducedMotion}
                onSkip={seq.skipAll}
                onReplay={() => seq.replay('outOfAmmo')}
              />
            ) : null}
            <dl className="counters">
              <Counter
                label="QSOs used"
                value={`${data.counters.consumedQsos} / ${data.game.rules.qsoAllowance}`}
                hint={`${data.counters.remainingAllowance} left`}
                info={`Your earliest ${data.game.rules.qsoAllowance} counting contacts of the month are your ammunition. This is how many of them you have used. Contacts after that do not count.`}
              />
              <Counter
                label="Eligible uploaded"
                value={data.counters.eligibleQsos}
                info={`Contacts you have uploaded that count this month: the right month, mode and band${data.game.rules.locatorRequired ? ', with a valid locator' : ''}. Only the earliest ${data.game.rules.qsoAllowance} are used.`}
              />
              <Counter
                label="On-board contacts"
                value={data.counters.onBoardContacts}
                info={`Used contacts whose locator is inside the ${data.game.rules.region.cols}×${data.game.rules.region.rows} battlefield, so they can fire at a square.`}
              />
              <Counter
                label="Distinct shots"
                value={data.counters.uniqueShots}
                info="Different squares you have fired at. The first contact in a square fires the shot."
              />
              <Counter
                label="Hits"
                value={data.counters.hits}
                info={`Shots that landed on a square hiding part of an enemy machine. Each hit scores ${plural(data.game.rules.scoring.hitPoints, 'point')}.`}
              />
              <Counter
                label="Repeat squares"
                value={data.counters.duplicateSquareContacts}
                info={
                  data.game.rules.hitMode !== 'team' && (data.game.rules.armour ?? 1) > 1
                    ? 'Contacts in a square you had already fired at that could not hit it again: a miss, a square already knocked out, or the same station twice. They use allowance but do not fire.'
                    : 'Contacts in a square you had already fired at. They use allowance but do not fire a new shot.'
                }
              />
              <Counter
                label="Missing locator"
                value={data.counters.missingLocator}
                hint={data.game.rules.locatorRequired ? 'ignored: no allowance used' : undefined}
                info={
                  data.game.rules.locatorRequired
                    ? 'Contacts with no valid locator (grid square). They are ignored: no shot, and they do not use your allowance. Add the locator in your log and upload again to make them count.'
                    : 'Used contacts with no valid locator (grid square). They use allowance but cannot fire a shot.'
                }
              />
              {data.game.rules.uploadWithinHours !== undefined ? (
                <Counter
                  label="Too late to count"
                  value={data.counters.lateUploads}
                  hint="ignored: no allowance used"
                  info={`Contacts uploaded more than ${plural(data.game.rules.uploadWithinHours, 'hour')} after the QSO. This month they do not count: no shot, and they use none of your allowance. Upload as you go to make every contact count.`}
                />
              ) : null}
              <Counter
                label="Outside board"
                value={data.counters.outOfBoard}
                info="Used contacts whose locator is outside the battlefield. They use allowance but cannot fire a shot."
              />
              {data.game.rules.hitMode === 'shared' ? (
                <Counter
                  label="Taken by others"
                  value={data.counters.takenSquares}
                  hint="squares already hit by another player"
                  info="Contacts in a machine square that another player hit first (first come, first served). They use allowance but score nothing."
                />
              ) : data.game.rules.hitMode === 'team' ? (
                <Counter
                  label="Too late"
                  value={data.counters.takenSquares}
                  hint="squares other players had already finished"
                  info={`Contacts in a machine square that already had all ${data.game.rules.armour ?? 1} of its hits from other operators. They use allowance but score nothing.`}
                />
              ) : null}
            </dl>
            <h2 className="h4 infotip-host">
              Enemy fleet
              <InfoTip label="the enemy fleet">
                {fleetHidden
                  ? 'The fleet is secret this month: nobody knows how many machines there are or how big they are. Each machine appears here once it is destroyed.'
                  : 'The machines hidden on the battlefield this month. The number is how many squares each one covers. Hit every square of a machine to destroy it.'}
                {(data.game.rules.armour ?? 1) > 1 ? ` Every machine square needs ${data.game.rules.armour} hits.` : ''} The whole fleet is revealed when the
                month is finalised.
              </InfoTip>
            </h2>
            {data.game.fog === 'thick' ? <p className="small muted">Which machines you hit is revealed when the fog clears.</p> : null}
            {fleetHidden ? (
              <p className="small muted">
                {data.fleetStatus.length
                  ? 'More machines may still be out there: the rest of the fleet is secret until the month is final.'
                  : 'Secret fleet: no machine has been destroyed yet, so nobody knows what is out there.'}
              </p>
            ) : null}
            <ul className="fleet fleet--status">
              {data.fleetStatus.map((m) => {
                const stampAt = activeFresh?.machines.get(m.ordinal);
                return (
                  <li
                    key={stampAt !== undefined ? `${m.ordinal}-run-${shown?.run ?? 0}` : m.ordinal}
                    className={`fleet__item${m.destroyed ? ' fleet__item--destroyed' : ''}${stampAt !== undefined ? ' fleet__item--fresh' : ''}`}
                    style={stampAt !== undefined ? { ['--fresh-delay' as string]: `${stampAt}ms` } : undefined}
                  >
                    <MachineIcon type={m.type} size={32} />
                    <span>
                      <strong>{m.name}</strong>
                      {/* One flex row, as before: the stamp is a span inside it. */}
                      <span>
                        ({m.length}) - {m.destroyed ? <span className="fleet__stamp">Destroyed ✓</span> : 'Hidden'}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {data.achievements.length ? (
              <>
                <h2 className="h4">Achievements</h2>
                <ul className="badges">
                  {data.achievements.map((a) => (
                    <li
                      key={a === 'fleet_destroyed' ? `${a}-${seq.run('badge')}` : a}
                      className={`badge${a === 'fleet_destroyed' && seq.phase('badge') === 'playing' ? ' badge--stamp-play' : ''}`}
                    >
                      ★ {ACHIEVEMENT_LABELS[a]}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            <p className="small muted">{data.recalculatedAt ? `Last recalculated ${utc(data.recalculatedAt)}.` : 'No contacts uploaded for this month yet.'}</p>
            {data.game.state !== 'completed' ? (
              <Link className="btn btn--primary" to="/upload">
                Upload more contacts
              </Link>
            ) : null}
          </aside>
        </div>
      ) : null}
    </section>
  );
}

/** What a game's state means for players, with the grace-period end date where it matters. */
function stateInfo(g: GameSummary): string {
  switch (g.state) {
    case 'scheduled':
      return 'This month has not started yet. Contacts count from the start of the month (UTC).';
    case 'active':
      return 'This month is running. Contacts made during it count, and uploads are open.';
    case 'closed':
      return `This month has ended, but uploads are still accepted until ${utc(g.submissionClosesAt)} (grace period), so the standings can still change.`;
    case 'completed':
      return 'Finalised: uploads are closed and the standings are final.';
  }
}

const FLEET_REVEALED_INFO =
  'The hidden fleet has been published for this month. Open the month to see where the machines were and to check that the fleet was not moved during the month.';

/** How finalised standings show a player who has since deleted their account (no board to show). */
const DELETED_PLAYER = 'Deleted player';

export function playerBoardPath(gameId: string, callsign: string): string {
  return `/history/${gameId}/${encodeURIComponent(callsign)}`;
}

/**
 * Thick fog (spec 017): callsigns, shots fired and contacts used only, with no rank or score,
 * until the results are final. Sorted by callsign by the server.
 */
function FoggedLeaderboardTable({ lb, clearsAt }: { lb: LeaderboardResponse; clearsAt: string }) {
  return (
    <div className="tablewrap" tabIndex={0} role="region" aria-label={`Leaderboard table for ${lb.game.name}`}>
      <p className="small">Thick fog: scores and ranks are hidden until the results are final on {dayMonth(clearsAt)}.</p>
      <table className="table table--leaderboard">
        <caption className="visually-hidden">Players in {lb.game.name}, in thick fog</caption>
        <thead>
          <tr>
            <ColumnHeader label="Callsign" />
            <ColumnHeader label="Shots fired" num info="Contacts that landed on the board. Whether they hit is hidden until the fog clears." />
            <ColumnHeader
              label="Contacts used"
              num
              info="Contacts used so far: the operator's earliest counting contacts of the month, up to the month's allowance."
            />
          </tr>
        </thead>
        <tbody>
          {lb.entries.map((e) => (
            <tr key={e.callsign}>
              <th scope="row" className="mono">
                {e.callsign}
                {e.handicap ? (
                  <>
                    {' '}
                    <HandicapBadge handicap={e.handicap} />
                  </>
                ) : null}
              </th>
              <td className="num">{e.shotsFired}</td>
              <td className="num">{e.consumedQsos}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LeaderboardTable({ lb, scoring, fogClearsAt }: { lb: LeaderboardResponse; scoring?: GameRules['scoring']; fogClearsAt?: string }) {
  if (lb.entries.length === 0) return <p className="muted">No scores yet for {lb.game.name}. Be the first to upload!</p>;
  if (lb.fogged) return <FoggedLeaderboardTable lb={lb} clearsAt={fogClearsAt ?? lb.game.submissionClosesAt} />;
  // Players under a thick fog handicap (spec 018) are not ranked in a live month: the server sends
  // them without results, after the ranked rows.
  const ranked = lb.entries.filter((e) => e.rank !== null);
  const inFog = lb.entries.filter((e) => e.rank === null);
  const columns = lb.provisional ? 8 : 9;
  return (
    <div className="tablewrap" tabIndex={0} role="region" aria-label={`Leaderboard table for ${lb.game.name}`}>
      {inFog.length > 0 ? (
        <p className="small">
          Players with a thick fog handicap are not ranked until the results are final on {dayMonth(fogClearsAt ?? lb.game.submissionClosesAt)}.
        </p>
      ) : null}
      <table className="table table--leaderboard">
        <caption className="visually-hidden">
          Leaderboard for {lb.game.name}
          {lb.provisional ? ' (provisional)' : ' (final)'}
        </caption>
        <thead>
          <tr>
            <ColumnHeader
              label="Rank"
              info="Place this month, by points. Ties are decided by machines destroyed, then hits, then fewer QSOs needed to reach the final score, then the earlier last scoring contact. Exact ties share a rank."
            />
            <ColumnHeader
              label="Callsign"
              info={lb.boardsAvailable ? "Select a callsign to see that operator's board: the squares they hit and missed this month." : undefined}
            />
            <ColumnHeader
              label="Points"
              num
              info={
                scoring
                  ? `${plural(scoring.hitPoints, 'point')} for each hit, plus ${scoring.destroyBonus} for each machine destroyed.`
                  : "Points for each hit, plus a bonus for each machine destroyed. The month's rules give the exact values."
              }
            />
            <ColumnHeader label="Shots" num info="Different squares the operator has fired at. Each new square is one shot." />
            <ColumnHeader label="Hits" num info="Shots that landed on a square hiding part of an enemy machine." />
            <ColumnHeader label="Destroyed" num info="Machines with every one of their squares hit." />
            <ColumnHeader label="QSOs" num info="Contacts used so far: the operator's earliest counting contacts of the month, up to the month's allowance." />
            <ColumnHeader
              label="Achievements"
              info="Badges for milestones: the first machine destroyed, three machines destroyed, and the entire fleet destroyed."
            />
            {lb.provisional ? null : (
              <ColumnHeader label="Certificate" info="Each operator's certificate of service for the month, to view, print or download as PDF or PNG." />
            )}
          </tr>
        </thead>
        <tbody>
          {ranked.map((e) => (
            <tr key={`${e.rank}-${e.callsign}`}>
              <td>{e.rank}</td>
              <th scope="row" className="mono">
                {lb.boardsAvailable && e.callsign !== DELETED_PLAYER ? (
                  <Link to={playerBoardPath(lb.game.id, e.callsign)} aria-label={`${e.callsign}'s board`}>
                    {e.callsign}
                  </Link>
                ) : (
                  e.callsign
                )}
                {e.handicap ? (
                  <>
                    {' '}
                    <HandicapBadge handicap={e.handicap} />
                  </>
                ) : null}
              </th>
              <td className="num strong">{e.score}</td>
              <td className="num">{e.uniqueShots}</td>
              <td className="num">{e.hits}</td>
              <td className="num">{e.machinesDestroyed}</td>
              <td className="num">{e.consumedQsos}</td>
              <td>
                {e.achievements.map((a) => (
                  <span key={a} className="badge badge--sm" title={ACHIEVEMENT_LABELS[a]}>
                    <span aria-hidden="true">★</span>
                    {/* On phones only the star shows; the name stays for screen readers and the tooltip. */}
                    <span className="badge__text"> {ACHIEVEMENT_LABELS[a]}</span>
                  </span>
                ))}
              </td>
              {lb.provisional ? null : (
                <td>
                  {e.callsign !== DELETED_PLAYER ? (
                    <Link to={certificatePath(lb.game.id, e.callsign)} aria-label={`${e.callsign}'s certificate`}>
                      View
                    </Link>
                  ) : null}
                </td>
              )}
            </tr>
          ))}
        </tbody>
        {inFog.length > 0 ? (
          <tbody className="table__fog-group">
            <tr>
              <th scope="colgroup" colSpan={columns}>
                In the fog
              </th>
            </tr>
            {inFog.map((e) => (
              <tr key={`fog-${e.callsign}`}>
                <td></td>
                <th scope="row" className="mono">
                  {e.callsign}
                  {e.handicap ? (
                    <>
                      {' '}
                      <HandicapBadge handicap={e.handicap} />
                    </>
                  ) : null}
                </th>
                <td className="num" colSpan={4}>
                  {HIDDEN_IN_FOG} ({plural(e.shotsFired, 'shot')} fired)
                </td>
                <td className="num">{e.consumedQsos}</td>
                <td></td>
                {lb.provisional ? null : <td></td>}
              </tr>
            ))}
          </tbody>
        ) : null}
      </table>
    </div>
  );
}

export function Leaderboard() {
  const { config } = useApp();
  const { search, navigate } = useRouter();
  const history = useFetch<{ games: GameSummary[] }>('/games/history');
  const gameId = search.get('game') ?? config?.currentGameId ?? null;
  const { data, error, loading } = useFetch<LeaderboardResponse>(gameId ? `/games/${gameId}/leaderboard` : null);
  return (
    <section>
      <div className="pagehead">
        <h1 tabIndex={-1}>Leaderboard</h1>
        {history.data ? (
          <label>
            Month{' '}
            <select value={gameId ?? ''} onChange={(e) => navigate(`/leaderboard?game=${e.target.value}`)}>
              {history.data.games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {loading && !data ? <Loading what="leaderboard" /> : null}
      {error ? (
        error instanceof ApiClientError && error.code === 'UNAUTHENTICATED' ? (
          <p className="notice">
            The leaderboard is visible to club members only. <Link to="/signin?next=/leaderboard">Sign in</Link>.
          </p>
        ) : (
          <ErrorNote error={error} />
        )
      ) : null}
      {data ? (
        <>
          <p className="muted">
            {data.game.name} · {plural(data.entries.length, 'ranked operator')} ·{' '}
            {data.provisional ? (
              <span className="tag tag--amber">
                Provisional - results can change until uploads close <span className="nowrap">{utc(data.game.submissionClosesAt)}</span>
              </span>
            ) : (
              <span className="tag">Final</span>
            )}
          </p>
          <LeaderboardTable lb={data} />
          <p className="small muted">
            Ranking: points, then machines destroyed, then hits, then fewer QSOs needed to reach the final score, then the earlier last scoring contact. Exact
            ties share a rank.
          </p>
        </>
      ) : null}
    </section>
  );
}

export function History() {
  const { data, error, loading } = useFetch<{ games: GameSummary[] }>('/games/history');
  return (
    <section>
      <h1 tabIndex={-1}>History</h1>
      {loading ? <Loading what="history" /> : null}
      {error ? <ErrorNote error={error} /> : null}
      {data ? (
        <ul className="cards cards--history">
          {data.games.map((g) => (
            <li key={g.id} className="card history-card">
              <h2 className="h4">
                <Link to={`/history/${g.id}`}>{g.name}</Link>
              </h2>
              <p className="small history-card__meta">
                <Explained label={`the ${g.state} state`} info={stateInfo(g)}>
                  <span className={`tag tag--state${g.state === 'completed' ? '' : ' tag--amber'}`}>{g.state}</span>
                </Explained>{' '}
                <span className="nowrap">{plural(g.playerCount, 'operator')}</span>
                {g.fleetRevealed ? (
                  <>
                    {' '}
                    <span aria-hidden="true">·</span>{' '}
                    <Explained label="fleet revealed" info={FLEET_REVEALED_INFO}>
                      fleet revealed
                    </Explained>
                  </>
                ) : null}
              </p>
              {g.endedEarly || g.replacesGameId ? (
                <p className="small muted">
                  {g.replacesGameId ? (
                    <>
                      Replaced the earlier game on <span className="nowrap">{utc(g.startsAt)}</span>.
                    </>
                  ) : null}
                  {g.replacesGameId && g.endedEarly ? ' ' : ''}
                  {g.endedEarly ? (
                    <>
                      Ended early on <span className="nowrap">{utc(earlyEndAt(g))}</span>.
                    </>
                  ) : null}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function HistoryGame({ id }: { id: string }) {
  const { principal, loading: signingIn } = useApp();
  const game = useFetch<GameDetail>(`/games/${id}`);
  const lb = useFetch<LeaderboardResponse>(`/games/${id}/leaderboard`);
  const final = game.data?.state === 'completed';
  // Spec 014: the signed-in player's own month, the month in numbers and what comes next.
  const me = useFetch<PlayerGameState>(principal && final ? `/me/games/${id}` : null);
  const summary = useFetch<MonthSummary>(final ? `/games/${id}/summary` : null);
  // What comes next: the game that replaced this one (spec 015), else next month's.
  const followingId = game.data ? (game.data.replacedByGameId ?? nextMonthGameId(id)) : null;
  const following = useFetch<GameDetail>(final && followingId ? `/games/${followingId}` : null);
  const [fleet, setFleet] = useState<FleetRevealResponse | null>(null);
  const [check, setCheck] = useState<{ ok: true } | { ok: false; reason: string } | null>(null);
  useEffect(() => {
    const g = game.data;
    if (!g || !g.fleetRevealed) return;
    void get<FleetRevealResponse>(`/games/${id}/fleet`).then(async (f) => {
      setFleet(f);
      // Independently recompute the layout from the revealed seed and check the commitment.
      setCheck(await checkFleet(g, f));
    });
  }, [game.data, id]);

  const own = !!principal && final && !!me.data && me.data.rank !== null;
  const reveal = useMemo(() => (own && fleet && me.data ? revealCaptions(fleet.machines, me.data.cells) : null), [own, fleet, me.data]);
  const steps = useMemo(() => (lb.data ? podium(lb.data) : []), [lb.data]);
  // Plan the moments once sign-in is known and everything they show has loaded, so they never restart.
  const loaded = final && !signingIn && !!lb.data && (!principal || !!me.data || !!me.error) && (!game.data?.fleetRevealed || !!fleet);
  const moments = useSeenMoments(principal?.callsign ?? null, final ? id : null);
  const specs = useMemo(
    () => (loaded ? historyMoments({ own, revealed: !!fleet, revealDurationMs: reveal?.durationMs ?? 0, podium: steps.length > 0 }) : []),
    [loaded, own, fleet, reveal, steps.length],
  );
  // Moments are not remembered between visits: each plays once per page load. Only the debrief is
  // noted, so the board stops pointing to last month's once it has been opened.
  const { markSeen } = moments;
  const onSeen = useCallback((ids: MomentId[]) => markSeen(ids.filter((m) => m === 'debrief')), [markSeen]);
  const seq = useMomentSequence(specs, { seen: NONE_SEEN, onSeen, key: loaded ? `${id}:${own}` : null });
  const shown = (mid: MomentId) => specs.some((s) => s.id === mid) && seq.phase(mid) !== 'waiting';

  if (game.error) return <ErrorNote error={game.error} />;
  if (!game.data) return <Loading what="game" />;
  const g = game.data;
  const mine = own ? me.data : null;
  const revealPhase = seq.phase('reveal');
  const next = nextBattle(following.data, Date.now());
  return (
    <section>
      <h1 tabIndex={-1}>{g.name}</h1>
      <ReplacementNote game={g} />
      <p className="muted">
        {utc(g.startsAt, false)} – {utc(g.endsAt, false)} ·{' '}
        <Explained label="the state" info={stateInfo(g)}>
          state <strong>{g.state}</strong>
        </Explained>{' '}
        ·{' '}
        <Explained
          label="the rules version"
          info="The version of the rule set used for this month. Any changes the organiser made while it ran are listed below."
        >
          rules v{g.rules.rulesVersion}
        </Explained>
        ,{' '}
        <Explained
          label="the engine version"
          info="The version of the scoring engine that computed these results. It is recorded so a finished month can be recomputed exactly the same way later."
        >
          engine v{g.engineVersion}
        </Explained>{' '}
        ·{' '}
        {g.rules.hideFleet && g.rules.fleet.length === 0 ? (
          <Explained label="the fleet" info="The fleet is secret this month: its size and make-up are revealed when the month is finalised.">
            fleet secret
          </Explained>
        ) : (
          <Explained label="the fleet" info="The size of each machine in this month's hidden fleet, in squares.">
            fleet {g.rules.fleet.map((m) => m.length).join('/')}
          </Explained>
        )}{' '}
        ·{' '}
        <Explained
          label="the region"
          info={`The battlefield: ${g.rules.region.name}, ${g.rules.region.cols}×${g.rules.region.rows} Maidenhead squares. ${g.rules.region.id} is its map identifier.`}
        >
          region {g.rules.region.id}
        </Explained>
      </p>
      <RulesChangedNotice game={g} />
      <RulesSummary game={g} heading="What counted" />
      {mine && fleet && reveal ? (
        <>
          <Board
            rules={g.rules}
            cells={mine.cells}
            caption={`${mine.game.name} - your board and the fleet you did not destroy`}
            fogLift={boardFogLift(g, mine.handicap)}
            outlines={shown('reveal') ? reveal.outlines : undefined}
            outlinesRun={seq.run('reveal')}
            outlinesPlay={revealPhase === 'playing'}
            momentControls={
              shown('reveal') ? (
                <MomentButtons phase={revealPhase} reducedMotion={seq.reducedMotion} onSkip={seq.skipAll} onReplay={() => seq.replay('reveal')} />
              ) : undefined
            }
          />
          {shown('reveal') ? (
            <MomentFrame
              phase={revealPhase}
              label="Fleet revealed"
              text={
                reveal.captions.length ? (
                  <>
                    <p className="small">The fleet you did not destroy, outlined on your board:</p>
                    <ul className="small">
                      {reveal.captions.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  'You destroyed every machine in the fleet.'
                )
              }
              reducedMotion={seq.reducedMotion}
            />
          ) : null}
        </>
      ) : fleet ? (
        <Board rules={g.rules} cells={revealedBoard(fleet.machines, withMask(g.rules))} caption={`${g.name} - revealed fleet`} fogLift={boardFogLift(g)} />
      ) : (
        <>
          {mine ? (
            // The player's own game: it carries their fog handicap (spec 018) while the month is open.
            <Board
              rules={mine.game.rules}
              cells={mine.cells}
              caption={`${mine.game.name} - your board`}
              fog={boardFog(mine.game)}
              fogLift={boardFogLift(mine.game, mine.handicap)}
              handicap={mine.handicap}
            />
          ) : null}
          <p className="notice">
            {g.state === 'completed' ? 'The organiser chose not to reveal this fleet.' : 'The fleet is revealed after the month is finalised.'}
          </p>
        </>
      )}
      {fleet ? (
        shown('verify') ? (
          <MomentFrame phase={seq.phase('verify')} label="Fleet verification" reducedMotion={seq.reducedMotion} onSkip={seq.skipAll}>
            <VerifyMoment result={check} committedAt={g.committedAt} play={seq.phase('verify') === 'playing'} />
          </MomentFrame>
        ) : !specs.length ? (
          <VerifyMoment result={check} committedAt={g.committedAt} play={false} />
        ) : null
      ) : null}
      {mine && shown('debrief') ? (
        <MomentFrame phase={seq.phase('debrief')} label="Debrief" reducedMotion={seq.reducedMotion} onSkip={seq.skipAll}>
          <DebriefCard
            month={g.name}
            callsign={principal!.callsign}
            play={seq.phase('debrief') === 'playing'}
            rows={debrief(
              {
                rank: mine.rank,
                of: summary.data?.players ?? lb.data?.entries.length ?? null,
                // A finalised month: its fog, if any, has cleared, so every value is present.
                score: mine.counters.score ?? 0,
                average: summary.data?.averageScore ?? null,
                hits: mine.counters.hits ?? 0,
                shots: mine.counters.uniqueShots ?? 0,
                destroyed: mine.counters.machinesDestroyed ?? 0,
                best: mine.bestContact,
              },
              true,
            )}
          />
        </MomentFrame>
      ) : null}
      {mine && mine.fleetDestroyedAt && (g.rules.hitMode === 'shared' || g.rules.hitMode === 'team') ? (
        <HonourRollCard roll={honourRoll(mine, principal!.callsign)} />
      ) : null}
      {principal && lb.data ? (
        own && lb.data.provisional === false ? (
          <p className="certificate-link">
            <Link className="btn" to={certificatePath(id, principal.callsign)}>
              View my certificate
            </Link>{' '}
            <span className="small muted">Print it, or download it as PDF or PNG.</span>
          </p>
        ) : lb.data.provisional ? (
          <p className="small muted">Certificates are issued once the results are final.</p>
        ) : null
      ) : null}
      {next ? <NextBattleLine next={next} /> : null}
      <h2>{lb.data?.provisional === false ? 'Final standings' : 'Standings'}</h2>
      {steps.length && specs.some((s) => s.id === 'podium') ? (
        <MomentFrame
          phase={seq.phase('podium')}
          label="Podium"
          reducedMotion={seq.reducedMotion}
          onSkip={seq.skipAll}
          onReplay={() => seq.replay('podium')}
          holdSpace
          frameRef={seq.watch('podium')}
        >
          <Podium steps={steps} play={seq.phase('podium') === 'playing'} />
        </MomentFrame>
      ) : null}
      {lb.data ? (
        <LeaderboardTable lb={lb.data} scoring={game.data?.rules.scoring} />
      ) : lb.error ? (
        <ErrorNote error={lb.error} />
      ) : (
        <Loading what="standings" />
      )}
      {summary.data ? <MonthInNumbers s={summary.data} /> : null}
    </section>
  );
}

/** Another operator's board for a finished month: the squares they hit and missed, not their contacts. */
export function PlayerBoardPage({ id, callsign }: { id: string; callsign: string }) {
  const { data, error, loading } = useFetch<PublicPlayerBoard>(`/games/${id}/players/${encodeURIComponent(callsign)}`);
  // Their debrief, without the best contact: that stays with the player it belongs to (spec 014).
  const summary = useFetch<MonthSummary>(`/games/${id}/summary`);
  const back = (
    <p className="small">
      <Link to={`/history/${id}`}>← Back to the month</Link>
    </p>
  );
  if (error)
    return (
      <section>
        <h1 tabIndex={-1}>{callsign}</h1>
        {back}
        {error instanceof ApiClientError && error.code === 'UNAUTHENTICATED' ? (
          <p className="notice">
            Results are visible to club members only. <Link to={`/signin?next=${encodeURIComponent(playerBoardPath(id, callsign))}`}>Sign in</Link>.
          </p>
        ) : (
          <ErrorNote error={error} />
        )}
      </section>
    );
  if (loading || !data) return <Loading what={`${callsign}'s board`} />;
  const scoring = data.game.rules.scoring;
  return (
    <section>
      <h1 tabIndex={-1}>
        <span className="mono">{data.callsign}</span>&apos;s board
      </h1>
      {back}
      <div className="boardpage">
        <div className="boardpage__main">
          {/* The month is final, so its fog (or this player's handicap) lifts off the board when it comes into view; `handicap` puts the badge by the caption (spec 018). */}
          <Board
            rules={data.game.rules}
            cells={data.cells}
            caption={`${data.callsign} · ${data.game.name}`}
            handicap={data.handicap}
            fogLift={boardFogLift(data.game, data.handicap)}
          />
          <Legend shared={data.game.rules.hitMode === 'shared' || data.game.rules.hitMode === 'team'} armour={data.game.rules.armour} />
          <DebriefCard
            month={data.game.name}
            callsign={data.callsign}
            play={false}
            rows={debrief(
              {
                rank: data.rank,
                of: summary.data?.players ?? null,
                // Public boards exist only for finalised months: never fogged.
                score: data.counters.score ?? 0,
                average: summary.data?.averageScore ?? null,
                hits: data.counters.hits ?? 0,
                shots: data.counters.uniqueShots ?? 0,
                destroyed: data.counters.machinesDestroyed ?? 0,
              },
              false,
            )}
          />
        </div>
        <aside className="boardpage__side" aria-label="Result">
          <div className="scorecard infotip-host">
            <p className="scorecard__score">
              <span className="scorecard__value">{data.counters.score}</span> points
              <InfoTip label="points">
                {plural(scoring.hitPoints, 'point')} for each hit, plus {scoring.destroyBonus} for each machine destroyed. These are the final results for{' '}
                {data.game.name}.
              </InfoTip>
            </p>
            <p className="muted">Rank {data.rank} · final</p>
            <p className="small">
              <Link to={certificatePath(id, data.callsign)}>View certificate</Link>
            </p>
          </div>
          <dl className="counters">
            <Counter
              label="QSOs used"
              value={`${data.counters.consumedQsos} / ${data.game.rules.qsoAllowance}`}
              info={`The operator's earliest counting contacts of the month, up to the allowance of ${data.game.rules.qsoAllowance}.`}
            />
            <Counter label="Distinct shots" value={data.counters.uniqueShots} info="Different squares the operator fired at." />
            <Counter label="Hits" value={data.counters.hits} info="Shots that landed on a square hiding part of an enemy machine." />
            <Counter label="Destroyed" value={data.counters.machinesDestroyed} info="Machines with every one of their squares hit." />
          </dl>
          <h2 className="h4">Enemy fleet</h2>
          <ul className="fleet fleet--status">
            {data.fleetStatus.map((m) => (
              <li key={m.ordinal} className={`fleet__item${m.destroyed ? ' fleet__item--destroyed' : ''}`}>
                <MachineIcon type={m.type} size={32} />
                <span>
                  <strong>{m.name}</strong> ({m.length}) - {m.destroyed ? 'Destroyed ✓' : 'Survived'}
                </span>
              </li>
            ))}
          </ul>
          {data.achievements.length ? (
            <>
              <h2 className="h4">Achievements</h2>
              <ul className="badges">
                {data.achievements.map((a) => (
                  <li key={a} className="badge">
                    ★ {ACHIEVEMENT_LABELS[a]}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <p className="small muted">The contacts behind each shot stay private; only the squares are shown.</p>
        </aside>
      </div>
    </section>
  );
}
