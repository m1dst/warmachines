import { useApp } from '../lib/app-state.js';
import { Link } from '../lib/router.js';
import { MachineIcon } from '../components/Art.js';
import { utc } from '../lib/format.js';
import { describeBands, describeModes } from '@war-machines/shared';
import {
  NextMonthRules,
  RulesChangedNotice,
  RulesSummary,
  armourText,
  hiddenFleetText,
  sharedHitsText,
  teamHitsText,
  uploadDeadlineText,
} from '../components/Rules.js';

/** Rules and FAQ. All numbers come from the active game's immutable rules snapshot. */
export function Help() {
  const { currentGame: g, config, principal } = useApp();
  if (!g) return <p className="muted">Loading rules…</p>;
  const r = g.rules;
  const east = r.region.west + r.region.cols * 2;
  const south = r.region.north - r.region.rows;
  const fleetCells = r.fleet.reduce((a, m) => a + m.length, 0);
  const fleetHidden = !!r.hideFleet && r.fleet.length === 0;
  return (
    <section className="prose">
      <h1 tabIndex={-1}>Rules &amp; help</h1>
      <RulesChangedNotice game={g} />
      <RulesSummary game={g} />
      <p>
        Months can be set up differently: see all the <Link to="/options">game options</Link> and ask the organisers for a scenario.
      </p>
      <NextMonthRules current={g} />
      <p className="muted">
        Rules for <strong>{g.name}</strong> (rules v{r.rulesVersion}, engine v{g.engineVersion}). Each month's rules are fixed when the month starts. The
        organisers can change only which modes count and how contacts without a locator are treated during a month, and every such change is shown above.
      </p>

      <h2>The battlefield</h2>
      <p>
        The board covers {r.region.west}°E–{east}°E and {south}°N–{r.region.north}°N as a {r.region.cols}×{r.region.rows} grid. Each square is one
        four-character Maidenhead locator (2° of longitude × 1° of latitude). Columns A–{String.fromCharCode(64 + r.region.cols)} run west to east, rows 1–
        {r.region.rows} north to south - for example <span className="mono">JO20</span> is B3 and <span className="mono">JN58</span> is E5 on the default board.
        Six- and eight-character locators use their first four characters.
      </p>
      <p>Squares that are mostly sea are marked as blocked: machines are never deployed there, but a contact there still counts as a (missed) shot.</p>

      <h2 id="fog">Fog</h2>
      <p>
        {g.fog === 'thick'
          ? `This month is played in thick fog until the results are final on ${utc(g.submissionClosesAt)}.`
          : g.fog === 'fog'
            ? `This month is played in fog until the results are final on ${utc(g.submissionClosesAt)}.`
            : 'Some months are played in fog.'}{' '}
        In fog the map and the blocked squares are hidden, so nobody knows which area to target; your hits and misses, scores and ranks are shown as usual. In
        thick fog every result is hidden too: your board shows only the squares you fired at, and the leaderboard shows only who has played and how many shots
        they fired.
      </p>
      <p>
        The site is not just blurring the board: the hidden squares and results are never sent to your browser until the fog clears, so there is nothing to find
        by looking at the page. The fog never changes a result. It lifts when uploads close and the results are final, and your board then shows everything,
        scored exactly as it would have been without fog. With nothing to aim at, the best plan is to spread your contacts across the whole board.
      </p>

      <h3 id="fog-handicap">Fog handicap</h3>
      <p>
        {principal?.fogHandicap ? `You have a ${principal.fogHandicap === 'thick' ? 'thick fog' : 'fog'} handicap. ` : ''}
        If someone finds the game too easy, the organisers can give that one player a fog handicap, whatever the month&apos;s own fog. A fog handicap hides the
        map and the deployable squares from that player only; a thick fog handicap also hides all their results, from them and from everyone else, until the
        results are final. The handicap is shown by the player&apos;s callsign, lasts until the organisers remove it, and never changes a score: when the fog
        lifts the player is ranked with everyone else. The map is public, so a plain fog handicap is honour-based. In team and first come, first served months
        the other players still see the hits a thick-handicapped player makes on the shared board. See{' '}
        <Link to="/options#player-handicaps">Player handicaps</Link> for how a handicap combines with each option.
      </p>

      <h2>Your ammunition</h2>
      <ul>
        <li>
          Your <strong>earliest {r.qsoAllowance} QSOs</strong> of the calendar month (UTC) count, in time order, not upload order. Uploading an earlier QSO
          later re-orders your allowance.
        </li>
        <li>
          {r.locatorRequired
            ? "Contacts without a valid locator don't count at all: no shot, and they don't use allowance. Contacts outside the board do use allowance."
            : 'Every eligible QSO uses allowance, even without a locator or outside the board.'}
        </li>
        {r.bands && r.bands !== 'all' ? <li>Only contacts on {describeBands(r)} count this month.</li> : null}
        {r.uploadWithinHours !== undefined ? <li>{uploadDeadlineText(r.uploadWithinHours)}</li> : null}
        {r.hitMode === 'shared' ? <li>{sharedHitsText()}</li> : null}
        {r.hitMode === 'team' ? <li>{teamHitsText(r)}</li> : (r.armour ?? 1) > 1 ? <li>{armourText(r)}</li> : null}
        <li>Only the contacted station's locator (GRIDSQUARE) is used - never your own (MY_GRIDSQUARE).</li>
        <li>
          {r.hitMode !== 'team' && (r.armour ?? 1) > 1
            ? 'A square that is a miss, or a machine square already knocked out, cannot be shot again. Working it again (any band) uses allowance but scores nothing.'
            : 'Each square can be shot only once per month. Working the same square again (any band) uses allowance but scores nothing.'}
        </li>
        <li>{r.modes === 'all' ? 'Every mode counts: FT8, FT4, SSB, CW and the rest.' : `Only ${describeModes(r)} count this month; other modes don't.`}</li>
        <li>
          Organisers can count a whole group: phone (SSB, AM, FM and digital voice) or digital modes. See{' '}
          <Link to="/options#mode-groups">how mode groups work</Link>.
        </li>
      </ul>

      <h2>The enemy fleet{fleetHidden ? '' : ` (${fleetCells} squares)`}</h2>
      {fleetHidden ? <p>{hiddenFleetText()}</p> : null}
      <ul className="fleet">
        {r.fleet.map((m) => (
          <li key={m.type} className="fleet__item">
            <MachineIcon type={m.type} size={36} />
            <span>
              {m.name}: {m.length} squares in a straight line
            </span>
          </li>
        ))}
      </ul>
      <p>
        All players hunt the same secret fleet. Machines never overlap{r.placement.noTouch ? ' or touch' : ''}. A fingerprint of the fleet (
        <span className="mono small">{g.fleetCommitment.slice(0, 16)}…</span>) is published when the month starts, so after the reveal anyone can check it was
        never changed.
      </p>

      <h2>Scoring</h2>
      <ul>
        <li>Hit on a machine square: {r.scoring.hitPoints} point.</li>
        <li>Completely destroying a machine: +{r.scoring.destroyBonus} points.</li>
        <li>
          Ranking: points, then machines destroyed, then hits, then fewer QSOs needed to reach your final score, then the earlier last scoring contact. Exact
          ties share a rank.
        </li>
        <li>Achievements: first machine destroyed, three machines destroyed, entire fleet destroyed.</li>
      </ul>

      <h2>Deadlines</h2>
      <p>
        The month ends {utc(g.endsAt)}. Uploads for it are accepted until {utc(g.submissionClosesAt)} ({r.submissionGraceDays} days' grace); then results are
        final
        {r.revealFleetOnCompletion ? ' and the fleet is revealed' : ''}.
      </p>
      <p>
        The site marks the end of your month: a stamp when you destroy the whole fleet, a counter as your contacts run out, a countdown while uploads are still
        open, and, once results are final, the machines you never found, a debrief of your month, the podium and the month in numbers. Each plays each time you
        open the page (Skip ends them); nothing moves if your device is set to reduce motion. See <Link to="/options#when-the-month-ends">Game options</Link>{' '}
        for how this works with each option.
      </p>

      <h2>FAQ</h2>
      <details>
        <summary>Why are some squares striped (blocked)?</summary>
        <p>
          The board&apos;s land and sea were worked out once, before the first game, from a public map of coastlines and lakes (Natural Earth). Each square was
          checked at 1,600 points: if at least half of it is land, it is <strong>eligible</strong> and machines can be hidden there; otherwise it is{' '}
          <strong>blocked</strong> (mostly sea) and machines are never placed there. You can still shoot a blocked square; it is always a miss.
        </p>
      </details>
      <details>
        <summary>What is the live heatmap?</summary>
        <p>
          Switch on <strong>Live heatmap</strong> above a board to see where stations are on the air right now. Your browser listens to the public PSKReporter
          live feed of reception reports for the board&apos;s squares and shades each square by how many different stations were heard transmitting from it in
          the last 15 minutes; the number is shown in the corner. Select a square to see the callsigns. Only bands and modes that count this month are included,
          and beacon modes such as WSPR never are, because those stations cannot be worked.
        </p>
        <p>
          It starts empty and fills in while the page is open, and pauses while the page is hidden. It uses about 18 KB a second (around 65 MB an hour), so you
          may want it off on mobile data. Your browser connects to the feed&apos;s server (mqtt.pskreporter.info), which sees your IP address; nothing about you
          is sent. Being heard says nothing about where the hidden fleet is.
        </p>
      </details>
      <details>
        <summary>Can I get a certificate for a month?</summary>
        <p>
          Yes. Once a month&apos;s results are final, everyone in the final standings has a certificate of service with their placing, points, any medal (gold,
          silver or bronze for the top three) and the badges they earned. Open it from the month&apos;s history page or from{' '}
          <Link to="/profile">My certificates</Link> on your profile, then print it or download it as PDF or PNG. Its link and scannable code let anyone who can
          see the standings check it. See <Link to="/options#certificates">Game options</Link> for how it differs with each option.
        </p>
      </details>
      <details>
        <summary>Can I upload my whole log every time?</summary>
        <p>Yes. The browser only sends this month's contacts that count, and contacts already received are recognised. Nothing is counted twice.</p>
      </details>
      <details>
        <summary>My log has no STATION_CALLSIGN.</summary>
        <p>
          Then OPERATOR is used, and if that is also missing the contacts are attributed to you (trust-based). Logs from other callsigns are ignored unless your
          organiser links them to your account as aliases.
        </p>
      </details>
      <details>
        <summary>I operated a club or contest callsign.</summary>
        <p>
          Upload that station&apos;s log as it is. Contacts where OPERATOR is your callsign count for you, even though STATION_CALLSIGN is the club or contest
          call. Contacts made by other operators are ignored.
        </p>
      </details>
      <details>
        <summary>I made a mistake in my log.</summary>
        <p>
          Uploads only add contacts: once sent, a contact cannot be removed and its square cannot be changed, so a shot stays where it landed. Ask your club
          organiser to correct your log. They can remove the wrong contacts, and you then upload the right ones. Contacts you missed out can always be added
          with a normal upload.
        </p>
      </details>
      <details>
        <summary>I lost my access key.</summary>
        <p>
          Ask your organiser for a one-time recovery code and use the <Link to="/recover">recovery page</Link>. Your scores are kept.
        </p>
      </details>
      <details>
        <summary>Are contacts verified?</summary>
        <p>
          No - this is a friendly club competition run on the honour system. The server checks formats, dates and duplicates, and calculates every score itself.
        </p>
      </details>

      <h2>Privacy</h2>
      <p>
        {config?.clubName ?? 'The club'} stores your callsign, the minimum details of your eligible contacts (time, band, mode, worked callsign and locator) and
        hashed credentials. Your ADIF file is never stored. The leaderboard is{' '}
        {config?.leaderboardVisibility === 'members' ? 'visible to signed-in members only' : 'public'}. Once a month is finalised and its fleet revealed, each
        player&apos;s board for that month (the squares they hit and missed) can be opened from the standings with the same visibility; the contacts behind the
        shots are never shown to anyone else. You can download your data or request deletion on your profile page. The optional live heatmap connects your
        browser to a third-party feed only while you have it switched on (see the FAQ).
      </p>
    </section>
  );
}
