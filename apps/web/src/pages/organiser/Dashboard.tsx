/** Where an organiser starts: what is waiting, how the month is going, what others did (spec 020, US5). */
import { useState } from 'react';
import type { AttentionGroup, GameState, OrganiserDashboard } from '@war-machines/shared';
import { useApp } from '../../lib/app-state.js';
import { optionLabels } from '../../lib/certificate/layout.js';
import { plural, utc } from '../../lib/format.js';
import { forgetKey, isRemembered } from '../../lib/remembered-key.js';
import { Link } from '../../lib/router.js';
import { LoadState } from './common.js';
import { History } from './History.js';
import { useOrganiserData } from './use-organiser-api.js';

const STATE_WORDS: Record<GameState, string> = {
  scheduled: 'Not started yet',
  active: 'Running',
  closed: 'Ended, not final yet',
  completed: 'Final',
};

/** With the key on this device, anyone at this browser is an organiser (FR-2007). */
function RememberedKeyWarning() {
  const { principal } = useApp();
  const [remembered, setRemembered] = useState(() => isRemembered(principal?.callsign));
  const [forgotten, setForgotten] = useState(false);
  if (forgotten)
    return (
      <p className="notice notice--ok" role="status">
        Your key is no longer on this device. You are still signed in.
      </p>
    );
  return remembered ? (
    <div className="notice notice--warn">
      <p>
        This browser remembers your access key. Anyone who uses it can sign in as you, and read that key to make changes here. An organiser&apos;s key is better
        kept in a password manager.
      </p>
      <button
        type="button"
        className="btn"
        onClick={() => {
          forgetKey();
          setRemembered(false);
          setForgotten(true);
        }}
      >
        Forget it on this device
      </button>
    </div>
  ) : null;
}

function Group({ title, group, date, note }: { title: string; group: AttentionGroup; date: string; note: string }) {
  if (!group.count) return null;
  return (
    <section aria-label={title}>
      <h3 className="h4">
        {title} ({group.count})
      </h3>
      <p className="small muted">{note}</p>
      <ul className="attention">
        {group.accounts.map((a) => (
          <li key={a.id}>
            <Link to={`/organiser/accounts/${a.id}`}>{a.callsign}</Link>{' '}
            <span className="small muted">
              {date} {utc(a.at, false)}
              {a.organiser ? ' - an organiser' : ''}
            </span>
          </li>
        ))}
      </ul>
      {group.count > group.accounts.length ? <p className="small">The first {group.accounts.length} are listed.</p> : null}
    </section>
  );
}

export function Dashboard() {
  const { data, error } = useOrganiserData<OrganiserDashboard>('/dashboard');
  const waiting = data?.attention;
  const month = data?.currentGame;
  return (
    <section>
      <h1 tabIndex={-1}>Organiser dashboard</h1>
      <RememberedKeyWarning />
      <LoadState data={data} error={error} />
      {data && waiting ? (
        <>
          <h2 className="h3">Needs attention</h2>
          {waiting.deletionRequests.count + waiting.noKey.count + waiting.claims.count === 0 ? <p>Nothing needs your attention.</p> : null}
          <Group title="Deletion requests" group={waiting.deletionRequests} date="asked" note="These members asked for their account to be deleted." />
          <Group
            title="No access key yet"
            group={waiting.noKey}
            date="created"
            note="Whoever registers one of these callsigns next gets the account. Issue a recovery code to be sure it is the right person."
          />
          <Group
            title="Claimed in the last 14 days"
            group={waiting.claims}
            date="claimed"
            note="Someone registered these callsigns and took over the account. If it was the wrong person, suspend the account."
          />

          <h2 className="h3">This month</h2>
          {month ? (
            <dl className="details">
              <div>
                <dt>Game</dt>
                <dd>{month.game.name}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{STATE_WORDS[month.game.state]}</dd>
              </div>
              <div>
                <dt>Dates</dt>
                <dd>
                  {utc(month.game.startsAt)} to {utc(month.game.endsAt)}, uploads until {utc(month.game.submissionClosesAt)}
                </dd>
              </div>
              <div>
                <dt>Options</dt>
                <dd>{[...(month.game.fog ? [month.game.fog === 'thick' ? 'Thick fog' : 'Fog'] : []), ...optionLabels(month.game.rules)].join(', ')}</dd>
              </div>
              <div>
                <dt>Taking part</dt>
                <dd>
                  {plural(month.players, 'player')}, {plural(month.contacts, 'contact')} counted
                </dd>
              </div>
            </dl>
          ) : (
            <p className="muted">No month is running.</p>
          )}

          <h2 className="h3">Recent organiser actions</h2>
          <History actions={data.actions} label="Recent organiser actions" withAccount />
        </>
      ) : null}
    </section>
  );
}
