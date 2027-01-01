import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { KeyIssuedResponse, MeResponse } from '@war-machines/shared';
import { isValidBaseCallsign, normalizeCallsign } from '@war-machines/shared';
import { ApiClientError, errorText, post } from '../lib/api.js';
import { useApp } from '../lib/app-state.js';
import { Link, useRouter } from '../lib/router.js';
import { KeyDialog } from '../components/KeyDialog.js';
import { RememberKeyCheckbox } from '../components/RememberKey.js';
import { forgetKey, rememberKey } from '../lib/remembered-key.js';
import { UploadFlow } from '../features/upload/UploadFlow.js';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: { sitekey: string; callback: (t: string) => void; 'expired-callback'?: () => void }) => string;
      reset: (id?: string) => void;
    };
  }
}

function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (t: string | null) => void }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const render = () => el.current && window.turnstile?.render(el.current, { sitekey: siteKey, callback: onToken, 'expired-callback': () => onToken(null) });
    if (window.turnstile) {
      render();
      return;
    }
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
    s.async = true;
    s.onload = render;
    document.head.appendChild(s);
  }, [siteKey, onToken]);
  return <div ref={el} className="turnstile" />;
}

export function Join() {
  const { config, principal, setPrincipal } = useApp();
  const [callsign, setCallsign] = useState('');
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [issued, setIssued] = useState<KeyIssuedResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const confirmRef = useRef<((ok: boolean) => void) | null>(null);
  const normalized = normalizeCallsign(callsign);
  const valid = isValidBaseCallsign(normalized);

  if (principal && !issued) {
    return (
      <section>
        <h1 tabIndex={-1}>You're already signed in</h1>
        <p>
          Signed in as <strong>{principal.callsign}</strong>. <Link to="/upload">Upload a log</Link> or <Link to="/board">view your board</Link>.
        </p>
      </section>
    );
  }

  const closed = config?.registrationMode === 'closed';
  const register = async (): Promise<boolean> => {
    setError(null);
    try {
      const res = await post<KeyIssuedResponse>('/auth/register', { callsign: normalized, ...(turnstileToken ? { turnstileToken } : {}) });
      setIssued(res);
      // Wait for the member to confirm they saved the key before uploading.
      return await new Promise<boolean>((resolve) => {
        confirmRef.current = resolve;
      });
    } catch (e) {
      setError(e instanceof ApiClientError && e.code === 'CALLSIGN_TAKEN' ? `${e.message}` : errorText(e));
      return false;
    }
  };

  return (
    <section className="narrow">
      <h1 tabIndex={-1}>Join War Machines</h1>
      <p className="lead">Register with your callsign and your first log. You'll receive a private access key; no email or password needed.</p>
      {closed ? (
        <p className="notice notice--warn">Registration is currently closed. Please contact your club organiser.</p>
      ) : (
        <>
          <form className="form" onSubmit={(e) => e.preventDefault()}>
            <label htmlFor="callsign">Your callsign</label>
            <input
              id="callsign"
              name="callsign"
              autoComplete="username"
              autoCapitalize="characters"
              spellCheck={false}
              value={callsign}
              onChange={(e) => setCallsign(e.target.value)}
              aria-describedby="callsign-help"
              aria-invalid={callsign !== '' && !valid}
              maxLength={12}
              required
            />
            <p id="callsign-help" className="small muted">
              Your base callsign (e.g. G4ABC). Portable variants like G4ABC/P in your log are matched automatically. If your organiser has already loaded
              contacts for you, register here to get your key; you keep those contacts.
              {config?.registrationMode === 'allowlist' ? ' Registration is limited to the club list.' : ''}
            </p>
            {config?.turnstileSiteKey ? <Turnstile siteKey={config.turnstileSiteKey} onToken={setTurnstileToken} /> : null}
          </form>
          {error ? (
            <p className="notice notice--error" role="alert">
              {error} {error.includes('already registered') ? <Link to="/signin">Sign in instead</Link> : null}
            </p>
          ) : null}
          <UploadFlow
            identity={valid ? { callsign: normalized, aliases: [] } : null}
            submitLabel="Register and upload"
            beforeSend={register}
            disabledReason={
              !valid ? 'Enter a valid callsign first.' : config?.turnstileSiteKey && !turnstileToken ? 'Complete the verification check first.' : null
            }
          />
          <p className="small muted">
            Already registered? <Link to="/signin">Sign in with your key</Link>.
          </p>
        </>
      )}
      {issued ? (
        <KeyDialog
          callsign={issued.principal.callsign}
          accessKey={issued.accessKey}
          onConfirm={() => {
            setPrincipal(issued.principal);
            confirmRef.current?.(true);
          }}
        />
      ) : null}
    </section>
  );
}

export function SignIn() {
  const { setPrincipal } = useApp();
  const { navigate, search } = useRouter();
  const [callsign, setCallsign] = useState('');
  const [key, setKey] = useState('');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const me = await post<MeResponse>('/auth/login', { callsign: normalizeCallsign(callsign), accessKey: key });
      if (remember) rememberKey(me.principal!.callsign, key);
      else forgetKey();
      setPrincipal(me.principal);
      navigate(search.get('next') ?? '/board');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="narrow">
      <h1 tabIndex={-1}>Sign in</h1>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <label htmlFor="si-call">Callsign</label>
        <input
          id="si-call"
          autoComplete="username"
          autoCapitalize="characters"
          spellCheck={false}
          value={callsign}
          onChange={(e) => setCallsign(e.target.value)}
          required
          maxLength={12}
        />
        <label htmlFor="si-key">Access key</label>
        <input
          id="si-key"
          type="password"
          autoComplete="current-password"
          spellCheck={false}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          required
          placeholder="WM-XXXX-XXXX-…"
          maxLength={64}
        />
        <RememberKeyCheckbox id="si-remember" checked={remember} onChange={setRemember} />
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="btn btn--primary" type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className="small muted">
        Lost your key? Ask your club organiser for a one-time recovery code, then <Link to="/recover">recover your account</Link>. New here?{' '}
        <Link to="/join">Join</Link>.
      </p>
    </section>
  );
}

export function Recover() {
  const { setPrincipal } = useApp();
  const { navigate } = useRouter();
  const [callsign, setCallsign] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<KeyIssuedResponse | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      setIssued(await post<KeyIssuedResponse>('/auth/recover', { callsign: normalizeCallsign(callsign), recoveryCode: code }));
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <section className="narrow">
      <h1 tabIndex={-1}>Recover your account</h1>
      <p>
        Your organiser can issue a one-time recovery code (valid for 72 hours). Redeeming it gives you a new access key; your old key stops working. Your
        contacts and scores are kept.
      </p>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <label htmlFor="rc-call">Callsign</label>
        <input id="rc-call" autoComplete="username" value={callsign} onChange={(e) => setCallsign(e.target.value)} required maxLength={12} />
        <label htmlFor="rc-code">Recovery code</label>
        <input id="rc-code" autoComplete="one-time-code" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} required maxLength={64} />
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="btn btn--primary" type="submit">
          Get a new access key
        </button>
      </form>
      {issued ? (
        <KeyDialog
          title="Your new access key"
          callsign={issued.principal.callsign}
          accessKey={issued.accessKey}
          onConfirm={() => {
            setPrincipal(issued.principal);
            navigate('/board');
          }}
        />
      ) : null}
    </section>
  );
}
