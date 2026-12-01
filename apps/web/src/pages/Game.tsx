import { useEffect, useState, type ReactNode } from 'react';
import type { FleetRevealResponse, GameDetail, GameRules, GameSummary, LeaderboardResponse, PlayerGameState } from '@war-machines/shared';
import { computeFleetCommitment, generateFleet, revealedBoard } from '@war-machines/game-engine';
import { ApiClientError, errorText, get } from '../lib/api.js';
import { useApp } from '../lib/app-state.js';
import { ACHIEVEMENT_LABELS, plural, utc } from '../lib/format.js';
import { Link, useRouter } from '../lib/router.js';
import { Board, Legend } from '../components/Board.js';
import { NextMonthRules, RulesChangedNotice, RulesSummary } from '../components/Rules.js';
import { MachineIcon } from '../components/Art.js';
import { InfoTip } from '../components/InfoTip.js';
import { UploadFlow } from '../features/upload/UploadFlow.js';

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
        processed in UTC order. Current battle: <strong>{currentGame?.name}</strong>.
      </p>
      <UploadFlow identity={{ callsign: principal.callsign, aliases: principal.aliases }} submitLabel="Upload contacts" />
    </section>
  );
}

function Counter({ label, value, hint, info }: { label: string; value: number | string; hint?: string; info?: ReactNode }) {
  return (
    <div className="counter">
      <dt>
        {label}
        {info ? <InfoTip label={label}>{info}</InfoTip> : null}
      </dt>
      <dd>
        {value}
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
  if (!principal) return <RequireSignIn next="/board" />;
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
      {data ? <RulesChangedNotice game={data.game} /> : null}
      {data ? (
        <div className="boardpage">
          <div className="boardpage__main">
            <Board
              rules={data.game.rules}
              cells={data.cells}
              caption={`${principal.callsign} · ${data.game.name}`}
              activity={!!config?.activityEnabled && data.game.id === config.currentGameId}
              live={!!config?.liveActivityEnabled && data.game.id === config.currentGameId}
            />
            <Legend shared={data.game.rules.hitMode === 'shared'} />
            <RulesSummary game={data.game} />
            {data.game.id === config?.currentGameId ? <NextMonthRules current={data.game} /> : null}
          </div>
          <aside className="boardpage__side" aria-label="Progress">
            <div className="scorecard infotip-host">
              <p className="scorecard__score">
                <span className="scorecard__value">{data.counters.score}</span> points
                <InfoTip label="points">
                  {plural(data.game.rules.scoring.hitPoints, 'point')} for each hit, plus {data.game.rules.scoring.destroyBonus} for each machine you destroy.
                  Your rank is your place among all players this month; scores can still change until the month is finalised.
                </InfoTip>
              </p>
              <p className="muted">
                {data.rank ? `Rank ${data.rank}` : 'Not ranked yet'} ·{' '}
                {data.game.state === 'completed' ? 'final' : data.game.state === 'closed' ? 'grace period' : 'in progress'}
              </p>
            </div>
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
                info="Contacts in a square you had already fired at. They use allowance but do not fire a new shot."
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
              ) : null}
            </dl>
            <h2 className="h4 infotip-host">
              Enemy fleet
              <InfoTip label="the enemy fleet">
                The machines hidden on the battlefield this month. The number is how many squares each one covers. Hit every square of a machine to destroy it.
                The whole fleet is revealed when the month is finalised.
              </InfoTip>
            </h2>
            <ul className="fleet fleet--status">
              {data.fleetStatus.map((m) => (
                <li key={m.ordinal} className={`fleet__item${m.destroyed ? ' fleet__item--destroyed' : ''}`}>
                  <MachineIcon type={m.type} size={32} />
                  <span>
                    <strong>{m.name}</strong> ({m.length}) - {m.destroyed ? 'Destroyed ✓' : 'Hidden'}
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

/** Inline text with an explanation that opens while the mouse is over the text (or via its "?"). */
function Explained({ label, info, children }: { label: string; info: ReactNode; children: ReactNode }) {
  return (
    <span className="explained">
      {children}
      <InfoTip label={label} floating>
        {info}
      </InfoTip>
    </span>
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

/** A leaderboard column header with an explanation (floating: the table scrolls sideways on phones). */
function ColHead({ label, num, info }: { label: string; num?: boolean; info?: ReactNode }) {
  return (
    <th scope="col" className={num ? 'num' : undefined}>
      {label}
      {info ? (
        <InfoTip label={label} floating>
          {info}
        </InfoTip>
      ) : null}
    </th>
  );
}

function LeaderboardTable({ lb, scoring }: { lb: LeaderboardResponse; scoring?: GameRules['scoring'] }) {
  if (lb.entries.length === 0) return <p className="muted">No scores yet for {lb.game.name}. Be the first to upload!</p>;
  return (
    <div className="tablewrap" tabIndex={0} role="region" aria-label={`Leaderboard table for ${lb.game.name}`}>
      <table className="table">
        <caption className="visually-hidden">
          Leaderboard for {lb.game.name}
          {lb.provisional ? ' (provisional)' : ' (final)'}
        </caption>
        <thead>
          <tr>
            <ColHead
              label="Rank"
              info="Place this month, by points. Ties are decided by machines destroyed, then hits, then fewer QSOs needed to reach the final score, then the earlier last scoring contact. Exact ties share a rank."
            />
            <ColHead label="Callsign" />
            <ColHead
              label="Points"
              num
              info={
                scoring
                  ? `${plural(scoring.hitPoints, 'point')} for each hit, plus ${scoring.destroyBonus} for each machine destroyed.`
                  : "Points for each hit, plus a bonus for each machine destroyed. The month's rules give the exact values."
              }
            />
            <ColHead label="Shots" num info="Different squares the operator has fired at. Each new square is one shot." />
            <ColHead label="Hits" num info="Shots that landed on a square hiding part of an enemy machine." />
            <ColHead label="Destroyed" num info="Machines with every one of their squares hit." />
            <ColHead label="QSOs" num info="Contacts used so far: the operator's earliest counting contacts of the month, up to the month's allowance." />
            <ColHead
              label="Achievements"
              info="Badges for milestones: the first machine destroyed, three machines destroyed, and the entire fleet destroyed."
            />
          </tr>
        </thead>
        <tbody>
          {lb.entries.map((e) => (
            <tr key={`${e.rank}-${e.callsign}`}>
              <td>{e.rank}</td>
              <th scope="row" className="mono">
                {e.callsign}
              </th>
              <td className="num strong">{e.score}</td>
              <td className="num">{e.uniqueShots}</td>
              <td className="num">{e.hits}</td>
              <td className="num">{e.machinesDestroyed}</td>
              <td className="num">{e.consumedQsos}</td>
              <td>
                {e.achievements.map((a) => (
                  <span key={a} className="badge badge--sm" title={ACHIEVEMENT_LABELS[a]}>
                    ★ {ACHIEVEMENT_LABELS[a]}
                  </span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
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
              <span className="tag tag--amber">Provisional - results can change until uploads close {utc(data.game.submissionClosesAt)}</span>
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
        <ul className="cards cards--list">
          {data.games.map((g) => (
            <li key={g.id} className="card">
              <h2 className="h4">
                <Link to={`/history/${g.id}`}>{g.name}</Link>
              </h2>
              <p className="small">
                <Explained label={`the ${g.state} state`} info={stateInfo(g)}>
                  <span className={`tag${g.state === 'completed' ? '' : ' tag--amber'}`}>{g.state}</span>
                </Explained>{' '}
                {plural(g.playerCount, 'operator')}
                {g.fleetRevealed ? (
                  <>
                    {' · '}
                    <Explained label="fleet revealed" info={FLEET_REVEALED_INFO}>
                      fleet revealed
                    </Explained>
                  </>
                ) : null}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function HistoryGame({ id }: { id: string }) {
  const game = useFetch<GameDetail>(`/games/${id}`);
  const lb = useFetch<LeaderboardResponse>(`/games/${id}/leaderboard`);
  const [fleet, setFleet] = useState<FleetRevealResponse | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  useEffect(() => {
    const g = game.data;
    if (!g || !g.fleetRevealed) return;
    void get<FleetRevealResponse>(`/games/${id}/fleet`).then(async (f) => {
      setFleet(f);
      // Independently recompute the layout from the revealed seed and check the commitment.
      try {
        const regenerated = generateFleet(f.seed, g.rules);
        const same = JSON.stringify(regenerated.map((m) => m.cells)) === JSON.stringify(f.machines.map((m) => m.cells));
        setVerified(same && (await computeFleetCommitment(f.seed, regenerated)) === g.fleetCommitment);
      } catch {
        setVerified(false);
      }
    });
  }, [game.data, id]);
  if (game.error) return <ErrorNote error={game.error} />;
  if (!game.data) return <Loading what="game" />;
  const g = game.data;
  return (
    <section>
      <h1 tabIndex={-1}>{g.name}</h1>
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
        <Explained label="the fleet" info="The size of each machine in this month's hidden fleet, in squares.">
          fleet {g.rules.fleet.map((m) => m.length).join('/')}
        </Explained>{' '}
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
      {fleet ? (
        <>
          <Board rules={g.rules} cells={revealedBoard(fleet.machines, g.rules)} caption={`${g.name} - revealed fleet`} />
          <p className={`notice ${verified ? 'notice--ok' : verified === false ? 'notice--error' : ''}`}>
            {verified === null
              ? 'Verifying fleet commitment…'
              : verified
                ? 'Fleet verified ✓ - recomputed from the revealed seed and matching the commitment published when the game started.'
                : 'Fleet verification failed.'}
            <InfoTip label="fleet verification" floating>
              When the month started, a fingerprint of the secret fleet (a SHA-256 commitment) was published. Your browser has now rebuilt the fleet from the
              revealed seed and compared it with that fingerprint. A match proves the fleet was not moved during the month.
            </InfoTip>
          </p>
        </>
      ) : (
        <p className="notice">
          {g.state === 'completed' ? 'The organiser chose not to reveal this fleet.' : 'The fleet is revealed after the month is finalised.'}
        </p>
      )}
      <h2>{lb.data?.provisional === false ? 'Final standings' : 'Standings'}</h2>
      {lb.data ? (
        <LeaderboardTable lb={lb.data} scoring={game.data?.rules.scoring} />
      ) : lb.error ? (
        <ErrorNote error={lb.error} />
      ) : (
        <Loading what="standings" />
      )}
    </section>
  );
}
