/** What an organiser can do to an account, or why not (spec 020). The server checks every rule again. */
import { useState } from 'react';
import type { FogHandicap, OrganiserAccount, OrganiserChangeResponse, RecoveryCodeResponse } from '@war-machines/shared';
import { Action, type ActionValues } from './ActionForm.js';
import { RecoveryCodeDialog, type NewCode } from './RecoveryCodeDialog.js';
import { useOrganiserApi } from './use-organiser-api.js';
import { plural, utc } from '../../lib/format.js';
import { HANDICAP_WORDS, nameOf } from './words.js';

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
  const [handicap, setHandicap] = useState<FogHandicap | ''>(a.handicap ?? 'fog');
  const name = nameOf(a);
  const why = whyNot(a);
  const post = <T extends OrganiserChangeResponse>(action: string, values: ActionValues) => send<T>('POST', `/accounts/${a.id}/${action}`, values);

  /** Sends a change that needs only what its form asks for, and announces it. */
  const simple = (action: string, message: string) => async (values: ActionValues) => onChanged((await post(action, values)).account, message);

  const changeHandicap = async (values: ActionValues) => {
    const res = await send<OrganiserChangeResponse>('POST', `/accounts/${a.id}/handicap`, { ...values, handicap: handicap || null });
    onChanged(res.account, handicap ? `${name} now plays with a ${HANDICAP_WORDS[handicap].toLowerCase()}.` : `${name} has no fog handicap any more.`);
  };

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
        {a.allowed.handicap ? (
          <Action
            label="Change the fog handicap"
            title={`Change the fog handicap of ${name}`}
            submitLabel="Save the handicap"
            onSubmit={changeHandicap}
            fields={
              <>
                <label htmlFor="handicap">Fog handicap</label>
                <select id="handicap" value={handicap} onChange={(e) => setHandicap(e.target.value as FogHandicap | '')}>
                  <option value="">None</option>
                  <option value="fog">Fog - map hidden</option>
                  <option value="thick">Thick fog - results hidden too</option>
                </select>
                {a.handicapRemovalReveals && handicap !== 'thick' ? (
                  <p className="notice notice--warn" role="status">
                    This shows {name}&apos;s results for this month to everyone straight away.
                  </p>
                ) : null}
              </>
            }
          >
            <p>Makes the game harder for {name} while everyone else plays as usual. Their score is not changed. It stays until an organiser removes it.</p>
          </Action>
        ) : null}
        {a.allowed.signOut ? (
          <Action
            label="Sign out everywhere"
            title={`Sign out ${name} everywhere`}
            submitLabel={`Sign out ${name}`}
            onSubmit={simple('sign-out', `${name} is signed out everywhere.`)}
          >
            <p>Ends every session of {name}. Their key still works, so they can sign in again. If someone else has the key, issue a recovery code instead.</p>
          </Action>
        ) : null}
        {a.allowed.suspend ? (
          <Action label="Suspend" title={`Suspend ${name}`} submitLabel={`Suspend ${name}`} danger onSubmit={simple('suspend', `${name} is suspended.`)}>
            <p>Signs {name} out everywhere, stops them signing in and hides them from the live leaderboard. Nothing is deleted, and it can be undone.</p>
          </Action>
        ) : null}
        {a.allowed.restore ? (
          <Action label="Restore" title={`Restore ${name}`} submitLabel={`Restore ${name}`} onSubmit={simple('restore', `${name} can sign in again.`)}>
            <p>{name} can sign in again with the key they had and is back on the live leaderboard. They stay signed out until they do.</p>
          </Action>
        ) : null}
      </div>
      {a.allowed.delete ? (
        <section className="danger-zone" aria-label="Delete this account">
          <h3 className="h4">Delete this account</h3>
          <p>{a.deletionRequestedAt ? `${name} asked for this on ${utc(a.deletionRequestedAt)}.` : `${name} has not asked for their account to be deleted.`}</p>
          <Action
            label="Delete the account"
            title={`Delete ${name}`}
            submitLabel={`Delete ${name} for good`}
            danger
            typeCallsign={name}
            ownKey
            onSubmit={simple('delete', 'The account has been deleted.')}
          >
            <p>This cannot be undone on the site. It removes:</p>
            <ul>
              <li>their access key, sign-ins and aliases</li>
              <li>
                {plural(a.stored.contacts, 'contact')} and {plural(a.stored.uploads, 'upload')}
              </li>
              <li>{plural(a.stored.unfinishedResults, 'result')} in months that are not final, and their certificates</li>
            </ul>
            <p>
              {a.stored.finalStandings ? `${plural(a.stored.finalStandings, 'final standing')} will stay, shown as "Deleted player". ` : ''}
              Anyone can register the callsign again. Leave the callsign out of the reason: the reason is kept.
            </p>
          </Action>
        </section>
      ) : null}
      {code ? <RecoveryCodeDialog {...code} onClose={() => setCode(null)} /> : null}
    </>
  );
}
