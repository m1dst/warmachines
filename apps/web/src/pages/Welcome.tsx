import { useApp } from '../lib/app-state.js';
import { handicapView } from '../lib/rules.js';
import { Link } from '../lib/router.js';
import { Board, emptyCells } from '../components/Board.js';
import { Emblem, MachineIcon } from '../components/Art.js';
import { utc } from '../lib/format.js';
import { describeModes } from '@war-machines/shared';
import { RulesChangedNotice } from '../components/Rules.js';
import { NextBattleCountdown, noGameRunning } from '../components/NextBattle.js';

export function Welcome() {
  const { config, currentGame, principal } = useApp();
  // A signed-in player with a fog handicap sees the battlefield in fog too (spec 018).
  const view = currentGame ? handicapView(currentGame, principal?.fogHandicap) : null;
  const rules = view?.rules;
  // A replacement game (ADR-0025) starts mid-month: its allowance counts from its own start.
  const replacement = currentGame?.replacesGameId ? currentGame : null;
  return (
    <>
      <section className="hero">
        <div className="hero__text">
          <Emblem className="hero__emblem" size={200} />
          <p className="eyebrow">{config?.clubName ?? 'War Machines'} · monthly radio competition</p>
          <h1 tabIndex={-1}>Hunt the hidden fleet with your radio contacts</h1>
          <p className="lead">
            Every contacted station's Maidenhead square is a shot on a shared 10×10 battlefield over Europe. Find and destroy the enemy war machines before the
            month runs out.
          </p>
          <div className="row">
            {principal ? (
              <>
                <Link className="btn btn--primary" to="/upload">
                  Upload this month's log
                </Link>
                <Link className="btn" to="/board">
                  My battle board
                </Link>
              </>
            ) : (
              <>
                <Link className="btn btn--primary" to="/join">
                  Join with your first log
                </Link>
                <Link className="btn" to="/signin">
                  I already have a key
                </Link>
              </>
            )}
          </div>
          {currentGame && noGameRunning(currentGame) ? (
            // The month's games were all finalised early: nothing is running until next month starts.
            <>
              <p className="next-battle" aria-label="Next battle">
                <span className="eyebrow">No battle running</span>
                <NextBattleCountdown last={currentGame} className="next-battle__text" />
              </p>
              <p className="small muted">
                Last battle: <strong>{currentGame.name}</strong> · ended, results final ·{' '}
                <Link to={`/leaderboard?game=${currentGame.id}`}>Final standings</Link>
              </p>
            </>
          ) : currentGame ? (
            <p className="small muted">
              Current battle: <strong>{currentGame.name}</strong> · ends {utc(currentGame.endsAt)} · uploads accepted until{' '}
              {utc(currentGame.submissionClosesAt)} · {currentGame.playerCount} operators in action
            </p>
          ) : null}
        </div>
        {rules ? (
          <div className="hero__board">
            <Board
              rules={rules}
              cells={emptyCells(rules)}
              caption="The battlefield"
              compact
              fog={view?.fog ?? null}
              handicap={view?.handicap ?? null}
              activity={!!config?.activityEnabled}
              live={!!config?.liveActivityEnabled}
            />
          </div>
        ) : null}
      </section>

      {currentGame ? <RulesChangedNotice game={currentGame} /> : null}
      <section className="steps" aria-labelledby="how">
        <h2 id="how">How it works</h2>
        <ol className="cards">
          <li className="card">
            <h3>1 · Get on the air</h3>
            <p>
              Make contacts as usual {replacement ? `from ${utc(replacement.startsAt)} to the end of the month` : 'during the calendar month (UTC)'}
              {rules
                ? rules.modes === 'all'
                  ? ', in any mode'
                  : rules.modeChoice
                    ? `; only contacts in ${describeModes(rules)} count`
                    : `; ${describeModes(rules)} count`
                : ''}
              . The earliest {rules?.qsoAllowance ?? 250} QSOs {replacement ? 'since this game started' : 'of the month'} are your ammunition.
            </p>
          </li>
          <li className="card">
            <h3>2 · Upload your ADIF</h3>
            <p>
              Drop your log in the browser. It's parsed locally; only this month's contacts that count are sent. Upload again whenever you like; duplicates
              never count twice.
            </p>
          </li>
          <li className="card">
            <h3>3 · Reveal the board</h3>
            <p>
              Each new on-board locator square fires one shot. Hits score {rules?.scoring.hitPoints ?? 1} point; destroying a whole machine adds{' '}
              {rules?.scoring.destroyBonus ?? 5}.
            </p>
          </li>
        </ol>
      </section>

      {rules ? (
        <section aria-labelledby="fleet">
          <h2 id="fleet">This month's enemy fleet</h2>
          {rules.fleet.length === 0 && rules.hideFleet ? (
            <p>
              Secret this month: nobody knows how many machines are out there or how big they are. Each one is identified when it is destroyed, and the whole
              fleet is revealed when the results are final.
            </p>
          ) : null}
          <ul className="fleet">
            {rules.fleet.map((m) => (
              <li key={m.type} className="fleet__item">
                <MachineIcon type={m.type} size={44} />
                <span>
                  <strong>{m.name}</strong>
                  <span className="pips" role="img" aria-label={`${m.length} squares`}>
                    {Array.from({ length: m.length }, (_, i) => (
                      <span key={i} className="pip" />
                    ))}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <p className="small muted">
            Every player hunts the same secret fleet. Positions stay hidden until the month is finalised. <Link to="/help">Full rules</Link>
          </p>
        </section>
      ) : null}
    </>
  );
}
