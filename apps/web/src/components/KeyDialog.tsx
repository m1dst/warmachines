/**
 * One-time access key reveal. The server never shows the key again; the member must save it, and
 * may also choose to remember it on this device (spec 004 FR-412a). Spec 011-adopt-radio-kit:
 * radio-kit's dialog (D11: its wording, and focus moves in on open and back on close).
 */
import { KeyDialog as KitKeyDialog } from '@sdarc/radio-kit/web';
import { keyStore } from '../lib/remembered-key.js';

export function KeyDialog({ callsign, accessKey, onConfirm, title }: { callsign: string; accessKey: string; onConfirm: () => void; title?: string }) {
  return (
    <KitKeyDialog
      callsign={callsign}
      accessKey={accessKey}
      onConfirm={onConfirm}
      store={keyStore}
      download={{ fileName: `war-machines-${callsign}-key.txt`, heading: 'War Machines access key' }}
      {...(title ? { title } : {})}
    />
  );
}
