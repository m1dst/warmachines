/**
 * What counts in a month, in plain words, straight from that month's rules snapshot; organiser
 * changes to a running month (ADR-0014); and next month's rules when the organiser has already
 * prepared it. Used on the board, upload, rules and history pages so players never have to guess.
 */
import { useEffect, useState } from 'react';
import {
  describeBands,
  describeModes,
  earlyEndAt,
  gameDisplayName,
  groupCoverage,
  isModeGroupToken,
  modesLabel,
  nextMonthGameId,
  type GameDetail,
  type GameRules,
  type FogMode,
  type PublicGameRules,
  type GameSummary,
  type RulesChange,
} from '@war-machines/shared';
import { Link } from '../lib/router.js';
import { get } from '../lib/api.js';
import { utc } from '../lib/format.js';

type Modes = GameRules['modes'];

/**
 * "Any mode", "FT8 and FT4 only" or "Phone and FT8 only". A snapshot without `modes` predates the
 * field: FT8 only. Reads the organiser's group choice when there is one (spec 019).
 */
export function modesText(rules: Pick<GameRules, 'modes' | 'modeChoice'>): string {
  return modesLabel(rules);
}

/** For a month counting mode groups: what each group covers, and that other modes need naming (spec 019). */
export function modeGroupNotes(rules: Pick<GameRules, 'modeChoice'>): string[] {
  const groups = (rules.modeChoice ?? []).filter(isModeGroupToken);
  if (!groups.length) return [];
  return [...groups.map((g) => `${g === 'phone' ? 'Phone' : 'Digital'} covers ${groupCoverage(g)}.`), 'Modes not in a group count only when named.'];
}

export function locatorText(rules: PublicGameRules): string {
  return rules.locatorRequired
    ? 'Contacts without a valid locator are ignored: no shot, and they use no allowance.'
    : 'Contacts without a valid locator use allowance but never fire a shot.';
}

/** Shared-hits months (ADR-0016): how a hit is claimed. */
export function sharedHitsText(): string {
  return "First come, first served: the earliest contact on the air with a machine square hits it for everyone, whenever it is uploaded. Later contacts with that square use allowance but score nothing, and the destroy bonus goes to whoever hits a machine's last square. Everyone sees who hit each square.";
}

/** Team months (ADR-0021): hits from different operators add up on one board. */
export function teamHitsText(rules: PublicGameRules): string {
  const armour = rules.armour ?? 1;
  return armour > 1
    ? `Team game: everyone fires at the same fleet. Each machine square needs ${armour} hits from ${armour} different operators, and everyone who hits it scores. When a machine is destroyed, every operator who hit it gets the destroy bonus. Everyone sees who hit each square.`
    : 'Team game: everyone fires at the same fleet. The first contact on the air with a machine square hits it for everyone, and when a machine is destroyed every operator who hit it gets the destroy bonus. Everyone sees who hit each square.';
}

/** Armoured months (ADR-0021), individual play: how a square takes several hits. */
export function armourText(rules: PublicGameRules): string {
  return `Armoured machines: each machine square needs ${rules.armour} hits to knock out. After the first hit, work another station in that square to hit it again (the same station twice does not count). Every hit scores.`;
}

/** Upload-deadline months (ADR-0022). */
export function uploadDeadlineText(hours: number): string {
  const span = hours % 24 === 0 ? `${hours / 24} day${hours === 24 ? '' : 's'}` : `${hours} hour${hours === 1 ? '' : 's'}`;
  return `Upload within ${span}: a contact counts only if it is uploaded within ${span} of the QSO time. Later uploads are ignored (no shot, no allowance used), so upload as you go.`;
}

/** Hidden-fleet months (ADR-0021). */
export function hiddenFleetText(): string {
  return "Hidden fleet: how many machines there are, and their sizes, stay secret. Each machine appears in your fleet list once it is destroyed, and the whole fleet is revealed when the month's results are final.";
}

/** Fog months (spec 017): what is hidden while the fog is in force, or that it was, once cleared. */
export function fogText(mode: FogMode, cleared: boolean): string {
  if (cleared)
    return mode === 'thick'
      ? 'This month was played in thick fog. The fog has cleared: every result is shown.'
      : 'This month was played in fog. The fog has cleared: the map and the deployable squares are shown.';
  return mode === 'thick'
    ? 'Thick fog: the map, the deployable squares and all results are hidden until the results are final. Your board shows only the squares you fired at.'
    : 'Fog: the map and the deployable squares are hidden until the results are final. Your hits and misses are shown as usual.';
}

function scoringText(rules: PublicGameRules): string {
  const { hitPoints, destroyBonus } = rules.scoring;
  return `${hitPoints} point${hitPoints === 1 ? '' : 's'} per hit, plus ${destroyBonus} for each machine destroyed`;
}

type SummaryGame = Pick<GameDetail, 'name' | 'rules' | 'submissionClosesAt' | 'state'> & Partial<Pick<GameDetail, 'startsAt' | 'replacesGameId'>>;

export function RulesSummary({ game, heading }: { game: SummaryGame; heading?: string }) {
  const r = game.rules;
  const title = heading ?? `What counts in ${game.name}`;
  return (
    <section className="rules-summary" aria-label={title}>
      <h2 className="h4">{title}</h2>
      <dl className="details">
        <div>
          <dt>Modes</dt>
          <dd>
            {modesText(r)}
            {modeGroupNotes(r).map((n) => (
              <span key={n} className="muted small rules-note">
                {n}
              </span>
            ))}
          </dd>
        </div>
        <div>
          <dt>Bands</dt>
          <dd>{r.bands === undefined || r.bands === 'all' ? 'All bands' : `${describeBands(r)} only`}</dd>
        </div>
        <div>
          <dt>Allowance</dt>
          <dd>
            {game.replacesGameId && game.startsAt
              ? `Your earliest ${r.qsoAllowance} QSOs from ${utc(game.startsAt)}, when this game started`
              : `Your earliest ${r.qsoAllowance} QSOs of the month (UTC)`}
          </dd>
        </div>
        <div className="details__wide">
          <dt>Locator</dt>
          <dd>{locatorText(r)}</dd>
        </div>
        {r.hitMode === 'shared' ? (
          <div className="details__wide">
            <dt>Hits</dt>
            <dd>{sharedHitsText()}</dd>
          </div>
        ) : null}
        {r.hitMode === 'team' ? (
          <div className="details__wide">
            <dt>Hits</dt>
            <dd>{teamHitsText(r)}</dd>
          </div>
        ) : (r.armour ?? 1) > 1 ? (
          <div className="details__wide">
            <dt>Armour</dt>
            <dd>{armourText(r)}</dd>
          </div>
        ) : null}
        {r.uploadWithinHours !== undefined ? (
          <div className="details__wide">
            <dt>Deadline</dt>
            <dd>{uploadDeadlineText(r.uploadWithinHours)}</dd>
          </div>
        ) : null}
        {r.hideFleet ? (
          <div className="details__wide">
            <dt>Fleet</dt>
            <dd>{hiddenFleetText()}</dd>
          </div>
        ) : null}
        {r.fog ? (
          <div className="details__wide">
            <dt>Fog</dt>
            <dd>{fogText(r.fog, game.state === 'completed')}</dd>
          </div>
        ) : null}
        <div>
          <dt>Scoring</dt>
          <dd>{scoringText(r)}</dd>
        </div>
        <div>
          <dt>Uploads</dt>
          <dd>{game.state === 'completed' ? 'Closed (results are final)' : `Open until ${utc(game.submissionClosesAt)}`}</dd>
        </div>
      </dl>
    </section>
  );
}

/** One change in plain words, e.g. "Modes changed from FT8 only to any mode". */
export function describeRulesChange(c: RulesChange): string {
  if (c.rule === 'modes') {
    // Mode names keep their case (FT8, not ft8); null means the field was absent: FT8 only.
    const phrase = (m: Modes | null) => (m === 'all' ? 'any mode' : `${describeModes({ modes: m ?? undefined })} only`);
    return `Modes changed from ${phrase(c.from as Modes | null)} to ${phrase(c.to as Modes)}.`;
  }
  return c.to === true ? 'Contacts without a valid locator no longer use allowance.' : 'Contacts without a valid locator use allowance again.';
}

/** Shown on a month's pages when its rules were changed after it started. */
export function RulesChangedNotice({ game }: { game: Pick<GameDetail, 'name' | 'state' | 'rulesChanges'> }) {
  const changes = game.rulesChanges ?? [];
  if (!changes.length) return null;
  // A widening change (more modes count) needs a re-upload; a narrowing one removed contacts.
  const counted = (m: RulesChange['from']): 'all' | string[] => (m === null ? ['FT8'] : m === 'all' ? 'all' : (m as string[]));
  // A change involving a mode group compares the exact modes, not the group words (spec 019).
  const before = (c: RulesChange) => counted(c.toModes !== undefined ? (c.fromModes ?? null) : c.from);
  const after = (c: RulesChange) => counted(c.toModes ?? c.to);
  const widened = (c: RulesChange) => {
    const from = before(c);
    const to = after(c);
    return from !== 'all' && (to === 'all' || to.some((m) => !from.includes(m)));
  };
  const narrowed = (c: RulesChange) => {
    const from = before(c);
    const to = after(c);
    return to !== 'all' && (from === 'all' || from.some((m) => !to.includes(m)));
  };
  const modeChanges = changes.filter((c) => c.rule === 'modes');
  const modesWidened = modeChanges.some(widened);
  const modesNarrowed = modeChanges.some(narrowed);
  const open = game.state !== 'completed';
  return (
    <div className="notice notice--warn rules-changed" role="note" aria-label={`Rule changes for ${game.name}`}>
      <p className="strong">The organisers changed the rules for {game.name}</p>
      <ul>
        {changes.map((c, i) => (
          <li key={i}>
            {utc(c.at, false)}: {describeRulesChange(c)}
          </li>
        ))}
      </ul>
      {open ? (
        <p>
          Scores were recalculated.
          {modesNarrowed ? ' Contacts in modes that no longer count were removed.' : ''}
          {modesWidened ? ' Upload your log again so contacts in newly counted modes are added; contacts already received are recognised.' : ''}
        </p>
      ) : null}
    </div>
  );
}

function sameCounting(a: PublicGameRules, b: PublicGameRules): boolean {
  return (
    JSON.stringify(a.modes ?? null) === JSON.stringify(b.modes ?? null) &&
    JSON.stringify(a.bands ?? 'all') === JSON.stringify(b.bands ?? 'all') &&
    !!a.locatorRequired === !!b.locatorRequired &&
    (a.hitMode ?? 'individual') === (b.hitMode ?? 'individual') &&
    (a.armour ?? 1) === (b.armour ?? 1) &&
    !!a.hideFleet === !!b.hideFleet &&
    (a.fog ?? null) === (b.fog ?? null) &&
    a.uploadWithinHours === b.uploadWithinHours &&
    a.qsoAllowance === b.qsoAllowance &&
    a.scoring.hitPoints === b.scoring.hitPoints &&
    a.scoring.destroyBonus === b.scoring.destroyBonus
  );
}

/**
 * Next month's rules, when the organiser has already prepared that game and they differ from the
 * current month's. Renders nothing otherwise (the API returns 404 for months not yet created).
 */
export function NextMonthRules({ current }: { current: Pick<GameDetail, 'id' | 'rules'> }) {
  const [next, setNext] = useState<GameDetail | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    // Next month's first game, also from a replacement such as 2026-12b (spec 015).
    const nextId = nextMonthGameId(current.id);
    if (!nextId) return;
    get<GameDetail>(`/games/${nextId}`, ctrl.signal)
      .then(setNext)
      .catch(() => setNext(null));
    return () => ctrl.abort();
  }, [current.id]);
  if (!next || sameCounting(next.rules, current.rules)) return null;
  return (
    <div className="notice">
      <RulesSummary game={next} heading={`Coming up: what counts in ${next.name}`} />
    </div>
  );
}

/**
 * Spec 015: says, in words, that a game replaced an earlier one part-way through the month, or was
 * ended early (and by which game it was replaced). Nothing when neither applies.
 */
export function ReplacementNote({ game }: { game: GameSummary }) {
  if (!game.replacesGameId && !game.endedEarly) return null;
  return (
    <div className="notice small replacement-note" role="note" aria-label={`About ${game.name}`}>
      {game.replacesGameId ? (
        <p>
          This game replaced the earlier <Link to={`/history/${game.replacesGameId}`}>{gameDisplayName(game.replacesGameId)}</Link> game on {utc(game.startsAt)}
          . Only contacts made from then on count here, with a full allowance.
        </p>
      ) : null}
      {game.endedEarly ? (
        <p>
          This game was ended early on {utc(earlyEndAt(game))}
          {game.replacedByGameId ? (
            <>
              {' '}
              and replaced by <Link to={`/history/${game.replacedByGameId}`}>{gameDisplayName(game.replacedByGameId)}</Link>
            </>
          ) : null}
          . Its standings are final as they stood then.
        </p>
      ) : null}
    </div>
  );
}
