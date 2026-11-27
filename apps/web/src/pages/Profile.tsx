import { useEffect, useState } from 'react';
import type { ImportStatus, KeyIssuedResponse } from '@war-machines/shared';
import { errorText, get, post } from '../lib/api.js';
import { useApp } from '../lib/app-state.js';
import { utc } from '../lib/format.js';
import { Link, useRouter } from '../lib/router.js';
import { KeyDialog } from '../components/KeyDialog.js';
import { forgetKey, isRemembered } from '../lib/remembered-key.js';

export function Profile() {
  const { principal, setPrincipal } = useApp();
  const { navigate } = useRouter();
  const [imports, setImports] = useState<ImportStatus[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rotated, setRotated] = useState<KeyIssuedResponse | null>(null);

  useEffect(() => {
    if (!principal) return;
    void get<{ imports: ImportStatus[] }>('/me/imports').then(
      (r) => setImports(r.imports),
      (e) => setError(errorText(e)),
    );
  }, [principal]);

  if (!principal)
    return (
      <section className="narrow">
        <h1 tabIndex={-1}>Profile</h1>
        <p>
          <Link to="/signin?next=/profile">Sign in</Link> to see your profile.
        </p>
      </section>
    );

  const act = async (fn: () => Promise<void>) => {
    setError(null);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const [keyRemembered, setKeyRemembered] = useState(() => isRemembered());

  const logout = (all: boolean) =>
    act(async () => {
      // Forget first: if the request fails or the page is left mid-request, the key must still go.
      forgetKey();
      await post('/auth/logout', { all });
      setPrincipal(null);
      navigate('/');
    });

  return (
    <section className="narrow">
      <h1 tabIndex={-1}>Profile</h1>
      <dl className="details">
        <div>
          <dt>Callsign</dt>
          <dd className="mono">{principal.callsign}</dd>
        </div>
        <div>
          <dt>Approved aliases</dt>
          <dd>{principal.aliases.length ? principal.aliases.join(', ') : 'None - ask your organiser to link contest or special-event callsigns'}</dd>
        </div>
        <div>
          <dt>This session expires</dt>
          <dd>{utc(principal.sessionExpiresAt)}</dd>
        </div>
      </dl>
      {message ? (
        <p className="notice notice--ok" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}

      <h2 className="h3">Import history</h2>
      {imports === null ? (
        <p className="muted">Loading…</p>
      ) : imports.length === 0 ? (
        <p className="muted">No uploads yet.</p>
      ) : (
        <div className="tablewrap" tabIndex={0} role="region" aria-label="Import history">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">File</th>
                <th scope="col">Mode</th>
                <th scope="col" className="num">
                  New
                </th>
                <th scope="col" className="num">
                  Duplicates
                </th>
                <th scope="col" className="num">
                  Rejected
                </th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {imports.map((i) => (
                <tr key={i.id}>
                  <td>{utc(i.createdAt)}</td>
                  <td>{i.source ?? '-'}</td>
                  <td>{i.mode === 'replace' ? `correction (${i.recordsRemoved} removed)` : 'add'}</td>
                  <td className="num">{i.recordsAccepted}</td>
                  <td className="num">{i.recordsDuplicate}</td>
                  <td className="num">{i.recordsRejected}</td>
                  <td>{i.status === 'completed' ? 'complete' : `incomplete (${i.batchesReceived.length}/${i.batchCount})`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="h3">Security</h2>
      <div className="row">
        <button type="button" className="btn" onClick={() => void act(async () => setRotated(await post<KeyIssuedResponse>('/auth/rotate-key', {})))}>
          Issue a new access key
        </button>
        <button type="button" className="btn" onClick={() => void logout(false)}>
          Sign out
        </button>
        <button type="button" className="btn" onClick={() => void logout(true)}>
          Sign out on all devices
        </button>
      </div>
      <p className="small muted">A new key immediately replaces the old one and signs out your other devices.</p>
      {keyRemembered ? (
        <p className="notice">
          Your access key is remembered on this device, so you are signed in automatically.{' '}
          <button
            type="button"
            className="linkbtn"
            onClick={() => {
              forgetKey();
              setKeyRemembered(false);
            }}
          >
            Forget it on this device
          </button>
        </p>
      ) : null}

      <h2 className="h3">Your data</h2>
      <div className="row">
        <a className="btn" href="/api/v1/me/export" download>
          Download my data (JSON)
        </a>
        <button
          type="button"
          className="btn btn--danger"
          onClick={() =>
            void act(async () => {
              if (
                !window.confirm(
                  'Request deletion of your account data? The organiser will remove your QSOs and credentials. Completed results remain as "Deleted player".',
                )
              )
                return;
              const r = await post<{ message: string }>('/me/deletion-request', {});
              setMessage(r.message);
            })
          }
        >
          Request deletion
        </button>
      </div>
      {rotated ? (
        <KeyDialog title="Your new access key" callsign={rotated.principal.callsign} accessKey={rotated.accessKey} onConfirm={() => setRotated(null)} />
      ) : null}
    </section>
  );
}
