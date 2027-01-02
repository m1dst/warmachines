/**
 * The one form behind every organiser action (spec 020, contracts/ui.md "Action form"): what will
 * happen, a reason, and where needed the callsign typed in and the organiser's own access key.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { normalizeCallsign } from '@war-machines/shared';
import { errorText } from '../../lib/api.js';

const REASON_MAX = 300;

export interface ActionValues {
  reason: string;
  /** With `typeCallsign`. */
  confirm?: string;
  /** With `ownKey`. */
  currentAccessKey?: string;
}

export interface ActionFormProps {
  /** Names the form, e.g. "Suspend M0ABC". */
  title: string;
  submitLabel: string;
  danger?: boolean;
  /** What will happen, in words. */
  children?: ReactNode;
  /** Extra fields, before the reason. */
  fields?: ReactNode;
  /** The callsign to type in before the action goes ahead. */
  typeCallsign?: string;
  /** Ask for the organiser's own access key. Never filled in from the key remembered on this device (FR-2007). */
  ownKey?: boolean;
  /** Does it. Throws to show the message in the form. */
  onSubmit: (values: ActionValues) => Promise<void>;
  onCancel: () => void;
}

export function ActionForm({ title, submitLabel, danger = false, children, fields, typeCallsign, ownKey = false, onSubmit, onCancel }: ActionFormProps) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [reason, setReason] = useState('');
  const [callsign, setCallsign] = useState('');
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => form.current?.querySelector<HTMLElement>('input, select')?.focus(), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return setError('Give a reason.');
    if (typeCallsign && normalizeCallsign(callsign) !== typeCallsign) return setError(`Type ${typeCallsign} to confirm.`);
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ reason: reason.trim(), ...(typeCallsign ? { confirm: callsign } : {}), ...(ownKey ? { currentAccessKey: key } : {}) });
    } catch (err) {
      setError(errorText(err));
      setKey('');
      setBusy(false);
    }
  };

  return (
    <form ref={form} className="form action-form" aria-label={title} autoComplete="off" onSubmit={(e) => void submit(e)}>
      {children}
      {fields}
      {typeCallsign ? (
        <>
          <label htmlFor={`${id}-call`}>Type {typeCallsign} to confirm</label>
          <input
            id={`${id}-call`}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={callsign}
            onChange={(e) => setCallsign(e.target.value)}
            maxLength={20}
            required
          />
        </>
      ) : null}
      <label htmlFor={`${id}-reason`}>Reason</label>
      <input
        id={`${id}-reason`}
        type="text"
        autoComplete="off"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        aria-describedby={`${id}-reason-help`}
        maxLength={REASON_MAX}
        required
      />
      <p id={`${id}-reason-help`} className="small muted">
        Organisers can read this. Leave out personal details.
      </p>
      {ownKey ? (
        <>
          <label htmlFor={`${id}-key`}>Your own access key</label>
          <input
            id={`${id}-key`}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-describedby={`${id}-key-help`}
            placeholder="WM-XXXX-XXXX-…"
            maxLength={64}
            required
          />
          <p id={`${id}-key-help`} className="small muted">
            Yours, not the member&apos;s. It shows that it is really you at this browser.
          </p>
        </>
      ) : null}
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="row">
        <button type="submit" className={`btn ${danger ? 'btn--danger' : 'btn--primary'}`} disabled={busy}>
          {busy ? 'Working…' : submitLabel}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** A button that opens an action's form beneath it, and gets the focus back on Cancel. */
export function Action({ label, onSubmit, ...form }: Omit<ActionFormProps, 'onCancel'> & { label: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    button.current?.focus();
    setOpen(false);
  };
  return (
    <div className="action">
      <button ref={button} type="button" className={`btn${form.danger ? ' btn--danger' : ''}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}
      </button>
      {open ? (
        <ActionForm
          {...form}
          onCancel={close}
          onSubmit={async (values) => {
            await onSubmit(values);
            close();
          }}
        />
      ) : null}
    </div>
  );
}
