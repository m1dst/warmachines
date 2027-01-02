/** Finding an account (spec 020, US2). The search stays in this page, never in its address (research R11). */
import { useEffect, useState } from 'react';
import type { OrganiserAccountList } from '@war-machines/shared';
import { plural, utc } from '../../lib/format.js';
import { Link } from '../../lib/router.js';
import { LoadState } from './common.js';
import { useOrganiserData } from './use-organiser-api.js';
import { STATUS_WORDS, labelsOf, nameOf } from './words.js';

const TYPING_PAUSE_MS = 300;

export function Accounts() {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [label, setLabel] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, TYPING_PAUSE_MS);
    return () => clearTimeout(t);
  }, [text]);
  const query = new URLSearchParams({ q, status, label, page: String(page) });
  const { data, error } = useOrganiserData<OrganiserAccountList>(`/accounts?${query}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filter = (set: (v: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value);
    setPage(1);
  };

  return (
    <section>
      <h1 tabIndex={-1}>Accounts</h1>
      <form className="form filters" role="search" aria-label="Find accounts" onSubmit={(e) => e.preventDefault()}>
        <div>
          <label htmlFor="acc-q">Callsign or alias</label>
          <input
            id="acc-q"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={12}
          />
        </div>
        <div>
          <label htmlFor="acc-status">Status</label>
          <select id="acc-status" value={status} onChange={filter(setStatus)}>
            <option value="">Any</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="deleted">Deleted</option>
          </select>
        </div>
        <div>
          <label htmlFor="acc-label">Show only</label>
          <select id="acc-label" value={label} onChange={filter(setLabel)}>
            <option value="">All accounts</option>
            <option value="organiser">Organisers</option>
            <option value="no-key">No access key yet</option>
            <option value="deletion-requested">Deletion requested</option>
            <option value="handicap">Fog handicap</option>
          </select>
        </div>
      </form>
      <p role="status" className="small">
        {data && !error ? `${plural(data.total, 'account')} found${pages > 1 ? `, page ${data.page} of ${pages}` : ''}.` : ''}
      </p>
      <LoadState data={data} error={error} />
      {data?.accounts.length && !error ? (
        <div className="tablewrap" tabIndex={0} role="region" aria-label="Accounts">
          <table className="table table--plain">
            <thead>
              <tr>
                <th scope="col">Callsign</th>
                <th scope="col">Status</th>
                <th scope="col">Labels</th>
                <th scope="col" className="num">
                  Contacts counted
                </th>
                <th scope="col">Created</th>
                <th scope="col">Last seen</th>
              </tr>
            </thead>
            <tbody>
              {data.accounts.map((a) => (
                <tr key={a.id}>
                  <th scope="row">
                    <Link to={`/organiser/accounts/${a.id}`}>{nameOf(a)}</Link>
                  </th>
                  <td>{STATUS_WORDS[a.status]}</td>
                  <td>
                    {labelsOf(a).map((l) => (
                      <span key={l} className="badge badge--sm">
                        {l}
                      </span>
                    ))}
                  </td>
                  <td className="num">{a.contactsCounted.toLocaleString('en-GB')}</td>
                  <td className="nowrap">{utc(a.createdAt, false)}</td>
                  <td className="nowrap">{a.lastSeenAt ? utc(a.lastSeenAt, false) : 'Not recently'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {pages > 1 ? (
        <nav className="row" aria-label="Pages of accounts">
          <button type="button" className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <button type="button" className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </nav>
      ) : null}
    </section>
  );
}
