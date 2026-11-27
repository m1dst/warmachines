/**
 * One-time access key reveal. The server never shows the key again; the member must save it, and
 * may also choose to remember it on this device (spec 004 FR-412a).
 */
import { useEffect, useRef, useState } from 'react';
import { forgetKey, isRemembered, rememberKey } from '../lib/remembered-key.js';
import { RememberKeyCheckbox } from './RememberKey.js';

export function KeyDialog({
  callsign,
  accessKey,
  onConfirm,
  title = 'Your access key',
}: {
  callsign: string;
  accessKey: string;
  onConfirm: () => void;
  title?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  // Pre-ticked when this device already remembers this member's key, so a new key replaces it.
  const [remember, setRemember] = useState(() => isRemembered(callsign));

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    }
  }, []);

  const download = () => {
    const text = `War Machines access key\n\nCallsign: ${callsign}\nAccess key: ${accessKey}\nSite: ${window.location.origin}\n\nKeep this safe. You need it to sign in on another device.\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `war-machines-${callsign}-key.txt`;
    a.click();
    URL.revokeObjectURL(url);
    setSaved(true);
  };

  return (
    <dialog ref={ref} className="dialog" aria-labelledby="key-title" aria-describedby="key-desc" onCancel={(e) => e.preventDefault()}>
      <h2 id="key-title" className="h3">
        {title}
      </h2>
      <p id="key-desc">
        This is shown <strong>only once</strong>. Save it now - you need it with your callsign <strong>{callsign}</strong> to sign in on another device. The
        club cannot read it back; a lost key needs organiser recovery.
      </p>
      <p className="key" data-testid="access-key">
        {accessKey}
      </p>
      <div className="row">
        <button
          type="button"
          className="btn"
          onClick={() =>
            void navigator.clipboard?.writeText(accessKey).then(() => {
              setCopied(true);
              setSaved(true);
            })
          }
        >
          {copied ? 'Copied ✓' : 'Copy key'}
        </button>
        <button type="button" className="btn" onClick={download}>
          Download as text file
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved my access key somewhere safe
      </label>
      <RememberKeyCheckbox id="kd-remember" checked={remember} onChange={setRemember} />
      <button
        type="button"
        className="btn btn--primary"
        disabled={!saved}
        onClick={() => {
          if (remember) rememberKey(callsign, accessKey);
          else if (isRemembered(callsign)) forgetKey();
          ref.current?.close();
          onConfirm();
        }}
      >
        Continue
      </button>
    </dialog>
  );
}
