/** Organiser actions, newest first: when, who, what, which account or month, and why (spec 020, FR-2020). */
import type { OrganiserAction } from '@war-machines/shared';
import { utc } from '../../lib/format.js';
import { Link } from '../../lib/router.js';
import { monthLabel } from './common.js';
import { actionWords } from './words.js';

/** `withAccount`: for the dashboard, where the actions are about different accounts. */
export function History({ actions, label, withAccount = false }: { actions: OrganiserAction[]; label: string; withAccount?: boolean }) {
  if (!actions.length) return <p className="muted">No organiser actions in the last 180 days.</p>;
  return (
    <div className="tablewrap" tabIndex={0} role="region" aria-label={label}>
      <table className="table table--plain">
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">By</th>
            <th scope="col">What</th>
            {withAccount ? <th scope="col">Account or month</th> : null}
            <th scope="col">Reason</th>
          </tr>
        </thead>
        <tbody>
          {actions.map((a, i) => (
            <tr key={`${a.at}-${i}`}>
              <td className="nowrap">{utc(a.at)}</td>
              <td>{a.by}</td>
              <td>{actionWords(a.action)}</td>
              {withAccount ? <td>{about(a)}</td> : null}
              <td>{a.reason ?? <span className="muted">No reason recorded</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function about(a: OrganiserAction) {
  if (a.account) return <Link to={`/organiser/accounts/${a.account.id}`}>{a.account.callsign ?? 'Deleted player'}</Link>;
  return a.gameId ? monthLabel(a.gameId) : '-';
}
