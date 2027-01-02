/**
 * Shows a new recovery code once (spec 020, US3, FR-2018). Built like the key dialog. The code is only
 * ever in this component's props: never in browser storage, so closing or reloading loses it.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { utc } from '../../lib/format.js';

export interface NewCode {
  callsign: string;
  code: string;
  expiresAt: string;
}

export function RecoveryCodeDialog({ callsign, code, expiresAt, onClose }: NewCode & { onClose: () => void }) {
  const id = useId();
  const box = useRef<HTMLDialogElement>(null);
  const copy = useRef<HTMLButtonElement>(null);
  const [passedOn, setPassedOn] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const d = box.current;
    if (d && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    }
    copy.current?.focus();
  }, []);

  return (
    // Escape must not lose the code: it cannot be shown again.
    <dialog ref={box} className="dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-how`} onCancel={(e) => e.preventDefault()}>
      <h2 id={`${id}-title`} className="h3">
        Recovery code for {callsign}
      </h2>
      <p>
        This is shown <strong>only once</strong>. It can be used once, until <strong>{utc(expiresAt)}</strong>.
      </p>
      <p className="key" data-testid="recovery-code">
        {code}
      </p>
      <div className="row">
        <button ref={copy} type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true))}>
          {copied ? 'Copied ✓' : 'Copy code'}
        </button>
      </div>
      <p id={`${id}-how`}>Give it to them in person or by a channel you trust, not a group chat. They enter it on the Recover page.</p>
      <label className="check">
        <input type="checkbox" checked={passedOn} onChange={(e) => setPassedOn(e.target.checked)} /> I have passed it on or saved it
      </label>
      <button
        type="button"
        className="btn btn--primary"
        disabled={!passedOn}
        onClick={() => {
          box.current?.close?.();
          onClose();
        }}
      >
        Close
      </button>
    </dialog>
  );
}
