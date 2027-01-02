import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ImportStatus, KeyIssuedResponse, Medal, MyCertificatesResponse } from '@war-machines/shared';
import { ordinal } from '@war-machines/shared';
import { errorText, get, post } from '../lib/api.js';
import { useApp } from '../lib/app-state.js';
import { utc } from '../lib/format.js';
import { Link, useRouter } from '../lib/router.js';
import { KeyDialog } from '../components/KeyDialog.js';
import { forgetKey, isRemembered } from '../lib/remembered-key.js';
import { ColumnHeader, InfoTip } from '../components/InfoTip.js';

/** One account detail; hovering anywhere on the row shows its explanation. */
function Detail({ label, info, children }: { label: string; info: string; children: ReactNode }) {
  return (
    <div data-tip-host="">
      <dt>
        {label}
        <InfoTip label={label} floating>
          {info}
        </InfoTip>
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

const MEDAL: Record<Medal, string> = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };

/** My certificates (spec 016): one line per finalised battle, newest first, with view and download links. */
function MyCertificates({ list }: { list: MyCertificatesResponse['certificates'] | 'error' | null }) {
  if (list === 'error') return <p className="muted">Your certificates could not be loaded. Reload the page to try again.</p>;
  if (list === null) return <p className="muted">Loading…</p>;
  if (list.length === 0) return <p className="muted">Your certificates appear here once a battle you played is final.</p>;
  return (
    <ul className="certificate-list">
      {list.map((c) => (
        <li key={c.gameId}>
          <span>
            <Link to={c.path}>{c.name}</Link>
            <span className="small muted">
              {' '}
              {ordinal(c.rank)} of {c.operators} · {c.score} points{c.medal ? ` · ${MEDAL[c.medal]} medal` : ''}
            </span>
          </span>
          <span className="small certificate-list__downloads">
            <Link to={`${c.path}?download=pdf`} aria-label={`Download the ${c.name} certificate as PDF`}>
              PDF
            </Link>{' '}
            ·{' '}
            <Link to={`${c.path}?download=png`} aria-label={`Download the ${c.name} certificate as PNG`}>
              PNG
            </Link>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Changing the access key needs the current one (spec 004 FR-417), so an open browser alone is not enough. */
function ChangeKeyForm({ callsign, onIssued, onCancel }: { callsign: string; onIssued: (issued: KeyIssuedResponse) => void; onCancel: () => void }) {
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onIssued(await post<KeyIssuedResponse>('/auth/rotate-key', { currentAccessKey: key }));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <form id="change-key" className="form" aria-label="Issue a new access key" onSubmit={(e) => void submit(e)}>
      {/* Tells password managers whose key this is. */}
      <input type="text" name="username" autoComplete="username" value={callsign} readOnly hidden />
      <label htmlFor="ck-key">Current access key</label>
      <input
        ref={input}
        id="ck-key"
        type="password"
        autoComplete="current-password"
        spellCheck={false}
        value={key}
        onChange={(e) => setKey(e.target.value)}
        aria-describedby="ck-help"
        required
        placeholder="WM-XXXX-XXXX-…"
        maxLength={64}
      />
      <p id="ck-help" className="small muted">
        Lost it? Ask your club organiser for a one-time recovery code instead.
      </p>
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="row">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? 'Checking…' : 'Replace my key'}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function Profile() {
  const { principal, setPrincipal } = useApp();
  const { navigate } = useRouter();
  const [imports, setImports] = useState<ImportStatus[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changingKey, setChangingKey] = useState(false);
  const changeKeyButton = useRef<HTMLButtonElement>(null);
  const [rotated, setRotated] = useState<KeyIssuedResponse | null>(null);
  const [certificates, setCertificates] = useState<MyCertificatesResponse['certificates'] | 'error' | null>(null);

  useEffect(() => {
    if (!principal) return;
    void get<{ imports: ImportStatus[] }>('/me/imports').then(
      (r) => setImports(r.imports),
      (e) => setError(errorText(e)),
    );
    void get<MyCertificatesResponse>('/me/certificates').then(
      (r) => setCertificates(r.certificates),
      () => setCertificates('error'),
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

  const closeChangeKey = () => {
    // Focus first, so it is not lost with the form, and the key dialog hands it back here.
    changeKeyButton.current?.focus();
    setChangingKey(false);
  };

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
        <Detail
          label="Callsign"
          info="Your account callsign. Contacts in your log count when STATION_CALLSIGN or OPERATOR is this callsign (portable suffixes such as /P are fine)."
        >
          <span className="mono">{principal.callsign}</span>
        </Detail>
        <Detail
          label="Approved aliases"
          info="Other callsigns the organiser has linked to your account, such as a contest or special-event call you operate alone. Contacts logged under them count for you."
        >
          {principal.aliases.length ? principal.aliases.join(', ') : 'None - ask your organiser to link contest or special-event callsigns'}
        </Detail>
        <Detail
          label="This session expires"
          info="When this browser will ask for your access key again. Sessions last 30 days; if your key is remembered on this device you are signed in again automatically."
        >
          {utc(principal.sessionExpiresAt)}
        </Detail>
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

      <h2 className="h3">My certificates</h2>
      <MyCertificates list={certificates} />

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
                <ColumnHeader label="When" info="When the upload started (UTC)." />
                <ColumnHeader
                  label="File"
                  info="The name of the log file you uploaded. The file itself never leaves your browser; only the contacts that count are sent."
                />
                <ColumnHeader
                  label="Mode"
                  info="Add merged the file with your earlier uploads. Correction (no longer offered; organisers now correct logs) replaced all your contacts for a month with the file; the number removed is shown."
                />
                <ColumnHeader label="New" num info="Contacts the server had not seen before." />
                <ColumnHeader label="Duplicates" num info="Contacts already received from an earlier upload. They are skipped, so nothing is counted twice." />
                <ColumnHeader label="Rejected" num info="Records the server refused after its own checks, for example a contact logged by another station." />
                <ColumnHeader
                  label="Status"
                  info="Complete, or incomplete if the upload stopped part-way (the numbers show batches received). Contacts that arrived are kept; upload the file again to send the rest."
                />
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

      <h2 className="h3">
        Security
        <InfoTip label="the security options" floating>
          Issue a new access key if yours may have been seen by someone else. You need your current key to do it; the old key stops working at once and your
          other devices are signed out. Sign out ends this browser&apos;s session and forgets a remembered key here; Sign out on all devices ends every session,
          everywhere. Your access key itself stays valid.
        </InfoTip>
      </h2>
      <div className="row">
        <button
          ref={changeKeyButton}
          type="button"
          className="btn"
          aria-expanded={changingKey}
          aria-controls={changingKey ? 'change-key' : undefined}
          onClick={() => setChangingKey((open) => !open)}
        >
          Issue a new access key
        </button>
        <button type="button" className="btn" onClick={() => void logout(false)}>
          Sign out
        </button>
        <button type="button" className="btn" onClick={() => void logout(true)}>
          Sign out on all devices
        </button>
      </div>
      {changingKey ? (
        <ChangeKeyForm
          callsign={principal.callsign}
          onCancel={closeChangeKey}
          onIssued={(issued) => {
            closeChangeKey();
            setRotated(issued);
          }}
        />
      ) : null}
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

      <h2 className="h3">
        Your data
        <InfoTip label="your data" floating>
          Download gives you everything this site holds about you as a JSON file: your account, aliases, uploaded contacts, upload history and results (never
          your access key). Request deletion asks the organiser to remove your contacts and credentials; finished months then show you as &quot;Deleted
          player&quot;.
        </InfoTip>
      </h2>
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
