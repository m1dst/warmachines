/**
 * Every setting a month can use, how they combine, and scenario ideas, so members can see what is
 * possible and ask the organisers for a scenario. Choices come from the engine (fleet presets,
 * limits); "This month" from the current game's frozen rules.
 *
 * Keep this page up to date: every new playing option gets a row in ROWS, an entry in
 * OPTION_FOR_RULE (enforced by the typecheck and web.test.tsx), its combinations in PLAY_STYLES or
 * the notes below it, and ideally a scenario. Player handicaps (spec 018) belong to players, not to
 * a month's rules, so they have their own section (PlayerHandicaps), not a row.
 */
import { useEffect, type ReactNode } from 'react';
import { FLEET_PRESETS } from '@war-machines/game-engine';
import { describeBands, modesLabel, type GameRules, type PublicGameRules } from '@war-machines/shared';
import { useApp } from '../lib/app-state.js';
import { Link } from '../lib/router.js';

const FLEET_LABELS: Record<string, string> = {
  'standard-14': 'Standard',
  'classic-17': 'Classic (hard)',
  'light-12': 'Light',
  'skirmish-10': 'Skirmish (easy)',
};

function fleetText(fleet: GameRules['fleet']): string {
  const cells = fleet.reduce((n, m) => n + m.length, 0);
  return `${fleet.length} machines, ${cells} squares (${fleet.map((m) => m.length).join(', ')})`;
}

function presetName(fleet: GameRules['fleet']): string {
  const lengths = fleet.map((m) => m.length).join('/');
  const hit = Object.entries(FLEET_PRESETS).find(([, f]) => f.map((m) => m.length).join('/') === lengths);
  return hit ? `${FLEET_LABELS[hit[0]] ?? hit[0]}: ${fleetText(fleet)}` : `Custom: ${fleetText(fleet)}`;
}

interface Row {
  name: string;
  what: string;
  /** One sentence, or a list shown as bullets. */
  choices: string | string[];
  /** Shown after the choices, such as a link to a related section. */
  more?: ReactNode;
  standard: string;
  current: (r: PublicGameRules) => string;
}

const ROWS: Row[] = [
  {
    name: 'Modes that count',
    what: 'Which logged modes can be shots.',
    choices:
      'Any mode, or a list of groups and modes: phone (SSB, AM, FM and digital voice), digital (every data mode), CW, or modes by name such as FT8 only or FT8 and FT4. Groups and modes combine, e.g. phone and FT8. Modes that are in no group, such as SSTV or a brand new mode, count only when named.',
    standard: 'Any mode',
    current: (r) => modesLabel(r),
  },
  {
    name: 'Bands that count',
    what: 'Which bands contacts must be on to be shots.',
    choices: 'All bands, or a list such as 20m only, 40m and 80m, or the WARC bands (30m, 17m, 12m).',
    standard: 'All bands',
    current: (r) => (r.bands === undefined || r.bands === 'all' ? 'All bands' : `${describeBands(r)} only`),
  },
  {
    name: 'QSO allowance',
    what: 'How many of your earliest contacts in the month count, in time order.',
    choices: 'Any number from 1 to 5,000; 100, 150, 200 and 250 are typical.',
    standard: '250',
    current: (r) => String(r.qsoAllowance),
  },
  {
    name: 'Contacts without a locator',
    what: 'What happens to contacts logged without a valid grid square.',
    choices: 'Ignored entirely (no allowance used), or they use allowance but never fire a shot.',
    standard: 'Ignored',
    current: (r) => (r.locatorRequired ? 'Ignored' : 'Use allowance, no shot'),
  },
  {
    name: 'Hits',
    what: 'Whether players hunt the fleet separately, race for the same squares, or work together.',
    choices:
      'Individual: everyone has their own board. First come, first served: the earliest contact on the air with a machine square hits it for everyone, and everyone sees who. Team: everyone fires at one shared board, hits from different operators add up, everyone who hits scores, and everyone who hit a machine shares its destroy bonus.',
    standard: 'Individual',
    current: (r) => (r.hitMode === 'shared' ? 'First come, first served' : r.hitMode === 'team' ? 'Team' : 'Individual'),
  },
  {
    name: 'Armour',
    what: 'How many hits each machine square needs before it is knocked out.',
    choices:
      '1 to 5 hits. In individual games each extra hit needs a contact with another station in that square; in team games each must come from a different operator. Not available with first come, first served.',
    standard: '1 hit',
    current: (r) => `${r.armour ?? 1} hit${(r.armour ?? 1) === 1 ? '' : 's'}`,
  },
  {
    name: 'Fleet',
    what: 'How many machines are hidden and how big they are.',
    choices: Object.entries(FLEET_PRESETS).map(([k, f]) => `${FLEET_LABELS[k] ?? k}: ${fleetText(f)}`),
    standard: 'Standard',
    current: (r) => (r.hideFleet && r.fleet.length === 0 ? 'Secret this month' : presetName(r.fleet)),
  },
  {
    name: 'Hidden fleet',
    what: 'Whether players know what they are looking for.',
    choices:
      'Shown: the fleet is listed from the start. Hidden: its size and make-up stay secret; each machine appears once destroyed, and all are revealed when results are final.',
    standard: 'Shown',
    current: (r) => (r.hideFleet ? 'Hidden' : 'Shown'),
  },
  {
    name: 'Fog',
    what: 'Whether players can see where to aim. The fog lifts when the results are final.',
    choices:
      'None: the map and the deployable squares are shown. Fog: the map and the deployable squares are hidden, so nobody knows which area to target; your hits and misses, scores and ranks are shown as usual. Thick fog: as fog, and every result is hidden too: your board shows only the squares you fired at, and the leaderboard shows only who has played and how many shots they fired.',
    more: (
      <>
        {' '}
        Organisers can also put one player in fog while everyone else plays as usual: see <a href="#player-handicaps">Player handicaps</a>.
      </>
    ),
    standard: 'None',
    current: (r) => (r.fog === 'thick' ? 'Thick fog' : r.fog === 'fog' ? 'Fog' : 'None'),
  },
  {
    name: 'Upload deadline',
    what: 'Whether contacts must be uploaded soon after they are made.',
    choices:
      'Off: upload any time until uploads close. Or a deadline in hours, such as 24: a contact counts only if it is uploaded within that time of the QSO; later uploads are ignored and use no allowance. Contacts the organisers load for members are exempt.',
    standard: 'Off',
    current: (r) => (r.uploadWithinHours === undefined ? 'Off' : `Within ${r.uploadWithinHours} hours`),
  },
  {
    name: 'Scoring',
    what: 'Points for each hit, and the bonus for destroying a whole machine.',
    choices: 'Hit points from 0 to 100; destroy bonus from 0 to 1,000.',
    standard: '1 per hit, 5 per machine',
    current: (r) => `${r.scoring.hitPoints} per hit, ${r.scoring.destroyBonus} per machine`,
  },
  {
    name: 'Machine placement',
    what: 'Whether hidden machines may touch each other.',
    choices: 'Machines may touch, or never touch (not even corners).',
    standard: 'May touch',
    current: (r) => (r.placement.noTouch ? 'Never touch' : 'May touch'),
  },
  {
    name: 'Upload grace period',
    what: 'How long after the month ends you can still upload that month’s contacts.',
    choices: '0 to 28 days.',
    standard: '3 days',
    current: (r) => `${r.submissionGraceDays} day${r.submissionGraceDays === 1 ? '' : 's'}`,
  },
  {
    name: 'Fleet reveal',
    what: 'Whether the hidden fleet is shown, with proof it was fixed in advance, once the month is final.',
    choices: 'Revealed, or kept secret.',
    standard: 'Revealed',
    current: (r) => (r.revealFleetOnCompletion ? 'Revealed' : 'Kept secret'),
  },
  {
    name: 'Board area',
    what: 'The 10 × 10 grid of 2° × 1° locator squares the battle is fought over. Sea squares are blocked: machines are never hidden there, so a shot there is always a miss.',
    choices: [
      'Central Europe: 2°E–22°E, 43°N–53°N.',
      'Central Europe, shifted east: 6°E–26°E, 44°N–54°N.',
      'UK and north-west Europe: 8°W–12°E, 49°N–59°N (Ireland, Great Britain, Benelux, northern France, Denmark). Any square with land, even a stretch of coast or a small island, can hide a machine. Good for VHF months such as 2m.',
      'New areas can be added anywhere in the world: ask the organisers.',
    ],
    standard: 'Central Europe',
    current: (r) => r.region.name,
  },
];

/**
 * Where each rules field is explained on this page (the option's row name), or null for internal
 * fields players never choose. Typed against every field of GameRules, so adding a rule without
 * documenting it here fails the typecheck: keep this page in step with the game (ADR-0021).
 */
export const OPTION_FOR_RULE: Record<keyof GameRules, string | null> = {
  rulesVersion: null,
  engineVersion: null,
  qsoAllowance: 'QSO allowance',
  modes: 'Modes that count',
  modeChoice: 'Modes that count',
  bands: 'Bands that count',
  locatorRequired: 'Contacts without a locator',
  hitMode: 'Hits',
  armour: 'Armour',
  hideFleet: 'Hidden fleet',
  uploadWithinHours: 'Upload deadline',
  fog: 'Fog',
  fleet: 'Fleet',
  scoring: 'Scoring',
  placement: 'Machine placement',
  submissionGraceDays: 'Upload grace period',
  revealFleetOnCompletion: 'Fleet reveal',
  region: 'Board area',
  mask: null,
};

export const OPTION_NAMES = ROWS.map((r) => r.name);

/** The anchor of an option's row, such as "option-hidden-fleet" (linked from the end-of-month "Next battle" line). */
export function optionAnchor(name: string): string {
  return `option-${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')}`;
}

/** How the end-of-game moments (spec 014) differ with each option. */
const MONTH_END: { option: string; text: string }[] = [
  {
    option: 'Team and first come, first served',
    text: 'Everyone shares one board, so when the last machine falls the whole club sees the fleet-destroyed moment, with an honour roll of everyone who hit a machine and who destroyed each one.',
  },
  {
    option: 'Hidden fleet',
    text: 'Destroying the whole fleet is still announced (the "Entire fleet destroyed" badge already says so). When results are final the reveal shows the whole fleet for the first time.',
  },
  {
    option: 'Armoured machines',
    text: 'A machine counts as destroyed only when every one of its squares has taken all its hits, so the fleet-destroyed moment waits for the last hit.',
  },
  {
    option: 'Upload deadline',
    text: 'During the grace period, the "you can still upload" reminder only appears while contacts from the end of the month can still be uploaded within the deadline.',
  },
  {
    option: 'Fleet reveal kept secret',
    text: 'There is no reveal and no fleet check, and the month in numbers names no square, since a square could show where a machine was. Your debrief is still shown.',
  },
  {
    option: 'Fog and thick fog',
    text: 'When the results are final the fog lifts off your board each time you open it, then the reveal and debrief play as usual. In thick fog there is no fleet-destroyed moment during the month, since nobody can know they have destroyed the fleet until the fog clears.',
  },
  {
    option: 'Fog handicap',
    text: 'A player with a fog handicap sees the fog lift off their board each time they open it once the results are final, with a line naming the handicap, then the reveal and debrief as usual. Under a thick fog handicap they get no fleet-destroyed moment during the month.',
  },
  { option: 'Another board', text: "Every moment works the same; captions use that board's locator squares." },
  {
    option: 'Replacement game',
    text: 'When the organisers replace a game part-way through the month, the first game ends there and then: its results are final at once, with its reveal and debrief, and the new game has its own moments at the end of the month.',
  },
];

/** How certificates differ with the options (spec 016). */
const CERTIFICATES: { option: string; text: string }[] = [
  {
    option: 'Team and first come, first served',
    text: 'If the club destroyed the whole fleet together, every certificate carries the "Fleet destroyed together" honour with its date.',
  },
  {
    option: 'Hidden fleet',
    text: 'Once results are final the fleet is revealed as usual, so the certificate shows your final board with the machines you did not find outlined.',
  },
  {
    option: 'Fleet reveal kept secret',
    text: 'The certificate shows no board and names no square, since either could show where a machine was. Your numbers, medal, badges and best shot (machine and time only) are still there.',
  },
  {
    option: 'Armoured machines',
    text: 'A machine appears under machines destroyed only once every one of its squares has taken all its hits.',
  },
  {
    option: 'Upload deadline',
    text: 'Certificates are issued once the results are final, after uploads close; the certificate gives the date the results became final.',
  },
  {
    option: 'Fog and thick fog',
    text: 'Certificates are issued once the results are final, when the fog has cleared, so they show the full board and every number as usual.',
  },
  {
    option: 'Fog handicap',
    text: 'The certificate says "Played under a fog handicap" or "Played under a thick fog handicap" under the placing. Every number is the same as it would be without the handicap.',
  },
  { option: 'Another board', text: "The certificate names the board area and uses that board's locator squares." },
  {
    option: 'Replacement game',
    text: 'Each game has its own certificates. A game ended early says so on the certificate, and its replacement says which game it replaced.',
  },
];

/** How the three play styles combine with armour and a hidden fleet. */
const PLAY_STYLES: { style: string; armour: string; hidden: string; bonus: string }[] = [
  {
    style: 'Individual',
    armour: 'Yes: each extra hit on a square must be a contact with a different station there.',
    hidden: 'Yes',
    bonus: 'You, when you knock out a machine’s last square on your own board.',
  },
  {
    style: 'First come, first served',
    armour: 'No: each square has only one hit, held by whoever was first.',
    hidden: 'Yes',
    bonus: 'Whoever hits the machine’s last square.',
  },
  {
    style: 'Team',
    armour: 'Yes: each hit on a square must come from a different operator.',
    hidden: 'Yes',
    bonus: 'Everyone who hit the machine.',
  },
];

export const SCENARIOS: { name: string; settings: string }[] = [
  { name: 'CW month', settings: 'CW only, 100 QSOs, Standard fleet.' },
  { name: 'Digital sprint', settings: 'Digital modes, 100 QSOs, first come, first served.' },
  { name: 'Phone challenge', settings: 'Phone, 150 QSOs, Light fleet.' },
  { name: '20m month', settings: '20m only, any mode, 250 QSOs.' },
  { name: 'Big fleet', settings: 'Any mode, 250 QSOs, Classic (hard) fleet, machines never touch.' },
  { name: 'Newcomers’ month', settings: 'Any mode, 250 QSOs, Skirmish (easy) fleet, 7-day grace period.' },
  { name: 'Club team night', settings: 'Team game, armour 2, Light fleet: every square needs two members, and everyone who helps shares the bonus.' },
  { name: 'Armoured assault', settings: 'Individual, armour 2, Skirmish (easy) fleet, 250 QSOs: work two different stations in each machine square.' },
  { name: 'Unknown enemy', settings: 'Hidden fleet, Standard fleet, any mode: nobody knows what is out there until it is destroyed.' },
  {
    name: '2m UK month',
    settings: 'UK and north-west Europe board, 2m FT8 only, Light fleet: VHF contacts reach fewer squares, so the fleet is smaller.',
  },
  { name: 'Daily dispatches', settings: 'Upload within 24 hours, first come, first served, any mode: log it, upload it, claim it before anyone else.' },
  { name: 'A blind month', settings: 'Thick fog plus a hidden fleet. Nobody knows what they hit or what they are hunting until the results are final.' },
  { name: 'Handicap the champion', settings: "Give last month's winner a thick fog handicap: they fire blind while everyone else plays as usual." },
  { name: 'Secret siege', settings: 'Team game, armour 3, hidden fleet, Skirmish (easy) fleet: the whole club against an unknown enemy.' },
];

/** How a player's fog handicap combines with the month's options (spec 018, research R12). */
const HANDICAP_COMBINATIONS: { option: string; fog: string; thick: string }[] = [
  { option: 'Fog', fog: 'No extra effect', thick: 'The player is in thick fog, everyone else in fog' },
  { option: 'Thick fog', fog: 'No extra effect', thick: 'No extra effect' },
  {
    option: 'Hidden fleet',
    fog: "The map is hidden from the player; the fleet's make-up is hidden from everyone",
    thick: 'The player knows nothing until the end',
  },
  { option: 'Armour', fog: 'Damage shown as usual', thick: 'Damage hidden from the player' },
  { option: 'Team, or first come, first served', fog: 'As usual', thick: 'The player fires blind; their hits are still shown to the others' },
  { option: 'Upload deadline', fog: 'Independent', thick: 'Independent' },
];

/** Player handicaps (spec 018): set per player by the organisers, so not a month option. */
export function PlayerHandicaps() {
  return (
    <section id="player-handicaps" aria-labelledby="player-handicaps-heading">
      <h2 id="player-handicaps-heading">Player handicaps</h2>
      <p>
        If someone finds the game too easy, the organisers can give that one player a fog handicap. Everyone else plays the month as its options say. A handicap
        lasts from month to month until the organisers remove it, it is shown openly by the player&apos;s callsign on the leaderboard, their board and their
        certificate, and it never changes a score: when the results are final the fog lifts and the player is ranked with everyone else.
      </p>
      <ul>
        <li>
          <strong>Fog handicap:</strong> A fog handicap hides the map and the deployable squares from that player only. Their hits and misses, score and rank
          are shown as usual. The map and the deployable squares are public, so this handicap is honour-based: a player could look them up elsewhere.
        </li>
        <li>
          <strong>Thick fog handicap:</strong> A thick fog handicap also hides every result: the player&apos;s board shows only the squares they fired at, and
          their score, hits and rank are hidden from them and from everyone else until the results are final. The leaderboard lists them unranked, &quot;In the
          fog&quot;. In team and first come, first served months the other players still see the hits the player makes on the shared board, so there the thick
          fog handicap is partly honour-based too.
        </li>
      </ul>
      <div className="tablewrap" tabIndex={0} role="region" aria-label="How a player handicap combines with the month's options">
        <table className="table options-table">
          <thead>
            <tr>
              <th scope="col">Month option</th>
              <th scope="col">With a fog handicap</th>
              <th scope="col">With a thick fog handicap</th>
            </tr>
          </thead>
          <tbody>
            {HANDICAP_COMBINATIONS.map((c) => (
              <tr key={c.option}>
                <th scope="row">{c.option}</th>
                <td data-label="With a fog handicap">{c.fog}</td>
                <td data-label="With a thick fog handicap">{c.thick}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Options() {
  const { currentGame: g, config } = useApp();
  // Links such as /options#option-armour land on that option's row.
  useEffect(() => {
    const hash = globalThis.location?.hash;
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, []);
  return (
    <section className="prose">
      <h1 tabIndex={-1}>Game options</h1>
      <p className="lead">
        Every month can be set up differently. Here is everything that can change, what it is set to now, and some ideas. If you would like to try a scenario,
        ask the organisers{config?.clubName ? ` of ${config.clubName}` : ''}
        {config?.clubUrl ? (
          <>
            {' '}
            (
            <a href={config.clubUrl} rel="noopener">
              club website
            </a>
            )
          </>
        ) : null}
        .
      </p>
      <p>
        A month&apos;s settings are fixed when it starts. During a month the organisers can only change which modes count and how contacts without a locator are
        treated, and any such change is announced on the site. See the <Link to="/help">rules</Link> for how the game works.
      </p>

      <div className="tablewrap">
        <table className="table options-table">
          <thead>
            <tr>
              <th scope="col">Option</th>
              <th scope="col">Choices</th>
              <th scope="col">Usual</th>
              <th scope="col">{g ? g.name : 'This month'}</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.name} id={optionAnchor(row.name)}>
                <th scope="row">
                  {row.name}
                  <span className="small muted options-table__what">{row.what}</span>
                </th>
                <td data-label="Choices">
                  {Array.isArray(row.choices) ? (
                    <ul className="options-table__list">
                      {row.choices.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  ) : (
                    row.choices
                  )}
                  {row.more}
                </td>
                <td data-label="Usual">{row.standard}</td>
                <td className="strong" data-label={g ? g.name : 'This month'}>
                  {g ? row.current(g.rules) : '…'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>How the options combine</h2>
      <p>
        Most options are independent and work together in any combination: modes, bands, the QSO allowance, contacts without a locator, the fleet, scoring,
        machine placement, the grace period and the fleet reveal can all be mixed freely, with any play style.
      </p>
      <p>The play style (the Hits option) decides how armour and a hidden fleet behave:</p>
      <div className="tablewrap" tabIndex={0} role="region" aria-label="How play styles combine with armour and a hidden fleet">
        <table className="table options-table">
          <thead>
            <tr>
              <th scope="col">Play style</th>
              <th scope="col">With armour</th>
              <th scope="col">With a hidden fleet</th>
              <th scope="col">Destroy bonus goes to</th>
            </tr>
          </thead>
          <tbody>
            {PLAY_STYLES.map((p) => (
              <tr key={p.style}>
                <th scope="row">{p.style}</th>
                <td data-label="With armour">{p.armour}</td>
                <td data-label="With a hidden fleet">{p.hidden}</td>
                <td data-label="Destroy bonus goes to">{p.bonus}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul>
        <li>
          <strong>Armour multiplies the work:</strong> armour 2 doubles the hits a fleet needs, so it pairs well with a lighter fleet or a larger allowance.
        </li>
        <li>
          <strong>Team games share the work:</strong> with armour, nobody can knock out a square alone, so the club has to cover the board together.
        </li>
        <li>
          <strong>A hidden fleet with &quot;kept secret&quot; reveal:</strong> machines you destroy are still shown, but the rest of the fleet is never
          published.
        </li>
        <li>
          <strong>Short-range months need a nearby board:</strong> on VHF (such as 2m) most contacts are within a few hundred kilometres, so pair a VHF band
          with a board around your club, like UK and north-west Europe, and a lighter fleet.
        </li>
        <li>
          <strong>Upload deadlines suit races:</strong> with first come, first served or a team game, a short deadline means the board shows what is happening
          now, not days later. It works with every other option.
        </li>
        <li id="replacement-games">
          <strong>A game can be replaced part-way through the month:</strong> the organisers can end the running game early and start a new one for the rest of
          the month, such as &quot;December 2026 (game 2)&quot;. It keeps every option of the game it replaced unless they change some (adding armour, a
          different board, another fleet), and always has a new fleet in new places. Only contacts made after the change count in the new game, with a full
          allowance; the first game&apos;s results are final as they stood.
        </li>
        <li>
          <strong>Fog hides where to aim:</strong> with a hidden fleet, fog keeps the map, the deployable squares and the fleet's make-up secret, but hits are
          still found. Thick fog with a hidden fleet is the hardest month: nothing is known until the end. With armour, thick fog hides the damage too (a square
          shows only that you fired at it); in team and first come, first served games it hides the other players&apos; shots. With an upload deadline, players
          must still upload in time without knowing whether it helps. On a board where every square can hold a machine, hiding the deployable squares means
          nothing, so fog only hides the map.
        </li>
        <li id="mode-groups">
          <strong>Mode groups count whole families of modes:</strong> phone counts SSB, AM, FM and digital voice, and digital counts every data mode, so nobody
          loses a shot to logging FM instead of SSB. Phone and CW logs often have no locator: with &quot;contacts without a locator don&apos;t count&quot;, many
          of those contacts fire no shot, so check that rule in a phone or CW month. Groups work with every other option (bands, the QSO allowance, fog and
          player handicaps): they only decide which contacts count. A mode in no group, such as SSTV, counts only when named.
        </li>
        <li>
          <strong>First come, first served cannot use armour:</strong> for several hits from different players on the same square, use a team game instead.
        </li>
      </ul>

      <PlayerHandicaps />

      <h2 id="when-the-month-ends">When the month ends</h2>
      <p>
        When you destroy the whole fleet, use up your contacts, the month ends or the results are final, the site marks the moment: a stamp on your board, a
        countdown to when uploads close, the fleet you never found and a debrief of your month. How these differ with the options:
      </p>
      <ul>
        {MONTH_END.map((m) => (
          <li key={m.option}>
            <strong>{m.option}:</strong> {m.text}
          </li>
        ))}
      </ul>

      <h3 id="certificates">Certificates</h3>
      <p>
        Once a month's results are final, every ranked operator has a certificate of service to view, print or download as PDF or PNG, with any medal (gold,
        silver or bronze for the top three) and badges they earned. How certificates differ with the options:
      </p>
      <ul>
        {CERTIFICATES.map((m) => (
          <li key={m.option}>
            <strong>{m.option}:</strong> {m.text}
          </li>
        ))}
      </ul>

      <h2>Scenario ideas</h2>
      <ul className="cards cards--list">
        {SCENARIOS.map((s) => (
          <li key={s.name} className="card">
            <h3 className="h4">{s.name}</h3>
            <p>{s.settings}</p>
          </li>
        ))}
      </ul>

      <h2>Want to try something?</h2>
      <p>
        Pick an option or scenario above and ask the organisers to run it for a month: each month is set up before it starts, so ask early (or, if a month is
        not working out, they can replace it part-way through). Have an idea for something new? Suggest it too. New options are added to this page as soon as
        they are available.
      </p>
    </section>
  );
}
