/** What an organiser can do to an account, or why not (spec 020). The server checks every rule again. */
import { useState } from 'react';
import type { OrganiserAccount, OrganiserChangeResponse, RecoveryCodeResponse } from '@war-machines/shared';
import { Action, type ActionValues } from './ActionForm.js';
import { RecoveryCodeDialog, type NewCode } from './RecoveryCodeDialog.js';
import { useOrganiserApi } from './use-organiser-api.js';
import { nameOf } from './words.js';

/** Why some or all actions are missing, or null. */
function whyNot(a: OrganiserAccount): string | null {
  if (a.status === 'deleted') return 'This account has been deleted. Nothing can be changed.';
  if (a.isSelf) return 'This is your own account. Another organiser or the command line can change it.';
  if (a.organiser) return `${nameOf(a)} is an organiser. Remove the role first, on the Organisers page.`;
  return null;
}

/** `onChanged` gets the account as it is after a change, and what to announce. */
export function AccountActions({ a, onChanged }: { a: OrganiserAccount; onChanged: (after: OrganiserAccount, message: string) => void }) {
  const send = useOrganiserApi();
  const [code, setCode] = useState<NewCode | null>(null);
  const name = nameOf(a);
  const why = whyNot(a);
  const post = <T extends OrganiserChangeResponse>(action: string, values: ActionValues) => send<T>('POST', `/accounts/${a.id}/${action}`, values);

  const issueCode = async (values: ActionValues) => {
    const res = await post<RecoveryCodeResponse>('recovery-code', values);
    setCode({ callsign: name, code: res.recoveryCode, expiresAt: res.expiresAt });
    onChanged(res.account, `Recovery code issued for ${name}. It was shown once and cannot be shown again.`);
  };

  return (
    <>
      <h2 className="h3">Actions</h2>
      {why ? <p>{why}</p> : null}
      <div className="actions">
        {a.allowed.recoveryCode ? (
          <Action label="Issue a recovery code" title={`Issue a recovery code for ${name}`} submitLabel="Issue the code" ownKey onSubmit={issueCode}>
            <p>
              For a member who has lost their access key. This signs {name} out everywhere and replaces any earlier code.{' '}
              {a.noKey ? 'Nobody else can register the callsign afterwards.' : 'Their present key works until the code is used.'} The code works once, for 72
              hours.
            </p>
          </Action>
        ) : null}
      </div>
      {code ? <RecoveryCodeDialog {...code} onClose={() => setCode(null)} /> : null}
    </>
  );
}
