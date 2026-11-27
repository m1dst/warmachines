/**
 * Every setting a month can use, so members can see what is possible and ask the organisers for a
 * scenario. Choices come from the engine (fleet presets, limits); "This month" from the current
 * game's frozen rules.
 */
import { FLEET_PRESETS } from '@war-machines/game-engine';
import { describeBands, describeModes, type GameRules } from '@war-machines/shared';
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
  standard: string;
  current: (r: GameRules) => string;
}

const ROWS: Row[] = [
  {
    name: 'Modes that count',
    what: 'Which logged modes can be shots.',
    choices: 'Any mode, or a list such as FT8 only, FT8 and FT4, CW only or SSB only.',
    standard: 'Any mode',
    current: (r) => (r.modes === 'all' ? 'Any mode' : `${describeModes(r)} only`),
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
    what: 'Whether players hunt the fleet separately or race for the same squares.',
    choices:
      'Individual: everyone has their own board. First come, first served: the earliest contact on the air with a machine square hits it for everyone, and everyone sees who.',
    standard: 'Individual',
    current: (r) => (r.hitMode === 'shared' ? 'First come, first served' : 'Individual'),
  },
  {
    name: 'Fleet',
    what: 'How many machines are hidden and how big they are.',
    choices: Object.entries(FLEET_PRESETS).map(([k, f]) => `${FLEET_LABELS[k] ?? k}: ${fleetText(f)}`),
    standard: 'Standard',
    current: (r) => presetName(r.fleet),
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
    what: 'The 10 × 10 grid of 2° × 1° locator squares the battle is fought over.',
    choices: 'Set once for the club’s installation: central Europe, or a variant shifted east.',
    standard: 'Central Europe',
    current: (r) => r.region.name,
  },
];

const SCENARIOS: { name: string; settings: string }[] = [
  { name: 'CW month', settings: 'CW only, 100 QSOs, Standard fleet.' },
  { name: 'Digital sprint', settings: 'FT8 and FT4 only, 100 QSOs, first come, first served.' },
  { name: 'Phone challenge', settings: 'SSB only, 150 QSOs, Light fleet.' },
  { name: '20m month', settings: '20m only, any mode, 250 QSOs.' },
  { name: 'Big fleet', settings: 'Any mode, 250 QSOs, Classic (hard) fleet, machines never touch.' },
  { name: 'Newcomers’ month', settings: 'Any mode, 250 QSOs, Skirmish (easy) fleet, 7-day grace period.' },
];

export function Options() {
  const { currentGame: g, config } = useApp();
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
              <tr key={row.name}>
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

      <h2>Scenario ideas</h2>
      <ul className="cards cards--list">
        {SCENARIOS.map((s) => (
          <li key={s.name} className="card">
            <h3 className="h4">{s.name}</h3>
            <p>{s.settings}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
