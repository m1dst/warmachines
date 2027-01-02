/** One account as an organiser sees it (spec 020, US2): details, what can be done, and what has been. */
import { type ReactNode } from 'react';
import type { OrganiserAccount } from '@war-machines/shared';
import { ordinal } from '@war-machines/shared';
import { plural, utc } from '../../lib/format.js';
import { AccountActions } from './AccountActions.js';
import { Done, LoadState, monthLabel, useDone } from './common.js';
import { History } from './History.js';
import { useOrganiserData } from './use-organiser-api.js';
import { HANDICAP_WORDS, STATUS_WORDS, labelsOf, nameOf } from './words.js';

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Details({ a }: { a: OrganiserAccount }) {
  return (
    <dl className="details">
      <Detail label="Status">{STATUS_WORDS[a.status]}</Detail>
      <Detail label="Created">{utc(a.createdAt)}</Detail>
      <Detail label="Last seen">{a.lastSeenAt ? utc(a.lastSeenAt) : 'Not recently'}</Detail>
      <Detail label="Access key">{a.accessKeySince ? `Since ${utc(a.accessKeySince)}` : 'None'}</Detail>
      <Detail label="Unused recovery code">{a.recoveryCodeExpiresAt ? `Expires ${utc(a.recoveryCodeExpiresAt)}` : 'None'}</Detail>
      <Detail label="Signed-in devices">{a.signedInDevices}</Detail>
      <Detail label="Fog handicap">{a.handicap ? `${HANDICAP_WORDS[a.handicap]}, since ${utc(a.handicapSetAt)}` : 'None'}</Detail>
      <Detail label="Contacts">{`${a.stored.contacts.toLocaleString('en-GB')} stored, ${a.contactsCounted.toLocaleString('en-GB')} counted`}</Detail>
      <Detail label="Aliases">{a.aliases.length ? a.aliases.join(', ') : 'None'}</Detail>
    </dl>
  );
}

export function Account({ id }: { id: string }) {
  const done = useDone();
  const { data: a, error, setData } = useOrganiserData<OrganiserAccount>(`/accounts/${id}`);
  if (!a)
    return (
      <section>
        <h1 tabIndex={-1}>Account</h1>
        <LoadState data={a} error={error} />
      </section>
    );
  return (
    <section>
      <h1 tabIndex={-1}>{nameOf(a)}</h1>
      {labelsOf(a).length ? (
        <ul className="badges" aria-label="Labels">
          {labelsOf(a).map((l) => (
            <li key={l} className="badge">
              {l}
            </li>
          ))}
        </ul>
      ) : null}
      <Done {...done} />
      {a.noKey ? (
        <p className="notice notice--warn">
          The next person to register this callsign gets this account and its contacts. To make sure it reaches the right person, issue a recovery code and give
          it to them yourself.
        </p>
      ) : null}
      {a.deletionRequestedAt ? (
        <p className="notice notice--warn">
          {nameOf(a)} asked for their account to be deleted on {utc(a.deletionRequestedAt)}.
          {a.organiser ? ' They are an organiser: remove that role first.' : ''}
        </p>
      ) : null}
      <LoadState data={a} error={error} />
      <Details a={a} />

      <AccountActions
        a={a}
        onChanged={(after, message) => {
          setData(after);
          done.say(message);
        }}
      />

      <h2 className="h3">Uploads</h2>
      {a.uploads.length ? (
        <>
          {a.stored.uploads > a.uploads.length ? (
            <p className="small muted">
              The newest {a.uploads.length} of {plural(a.stored.uploads, 'upload')}.
            </p>
          ) : null}
          <div className="tablewrap" tabIndex={0} role="region" aria-label="Uploads">
            <table className="table table--plain">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col" className="num">
                    Received
                  </th>
                  <th scope="col" className="num">
                    New
                  </th>
                  <th scope="col" className="num">
                    Duplicates
                  </th>
                  <th scope="col" className="num">
                    Rejected
                  </th>
                </tr>
              </thead>
              <tbody>
                {a.uploads.map((u, i) => (
                  <tr key={`${u.at}-${i}`}>
                    <td className="nowrap">{utc(u.at)}</td>
                    <td className="num">{u.received}</td>
                    <td className="num">{u.accepted}</td>
                    <td className="num">{u.duplicate}</td>
                    <td className="num">{u.rejected}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="muted">No uploads.</p>
      )}

      <h2 className="h3">Finished months</h2>
      {a.results.length ? (
        <ul>
          {a.results.map((r) => (
            <li key={r.gameId}>
              {monthLabel(r.gameId)}: {r.rank === null ? 'not ranked' : `${ordinal(r.rank)} of ${r.operators}`}, {plural(r.score, 'point')}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">None yet. Results appear here once a month is final.</p>
      )}

      <h2 className="h3">Organiser actions on this account</h2>
      <History actions={a.history} label="Organiser actions on this account" />
    </section>
  );
}
