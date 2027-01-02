/** Who can use the organiser area, adding others and giving up the role (spec 020, US1). */
import { useRef, useState } from 'react';
import { normalizeCallsign, type OrganiserList } from '@war-machines/shared';
import { useApp } from '../../lib/app-state.js';
import { utc } from '../../lib/format.js';
import { useRouter } from '../../lib/router.js';
import { Action, ActionForm, type ActionValues } from './ActionForm.js';
import { Done, LoadState, useDone } from './common.js';
import { useOrganiserApi, useOrganiserData } from './use-organiser-api.js';

type Row = OrganiserList['organisers'][number];

export function Organisers() {
  const { recheck } = useApp();
  const { navigate } = useRouter();
  const send = useOrganiserApi();
  const { data, error, setData } = useOrganiserData<OrganiserList>('/organisers');
  const [removing, setRemoving] = useState<Row | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const [callsign, setCallsign] = useState('');
  const done = useDone();

  const remove = async (row: Row, values: ActionValues) => {
    const res = await send<OrganiserList | { organisers: null }>('POST', `/organisers/${row.id}/remove`, values);
    setRemoving(null);
    if (res.organisers === null) {
      navigate('/');
      await recheck();
      return;
    }
    setData(res);
    done.say(`${row.callsign} is no longer an organiser.`);
  };
  const add = async (values: ActionValues) => {
    const call = normalizeCallsign(callsign);
    setData(await send<OrganiserList>('POST', '/organisers', { ...values, callsign: call }));
    setCallsign('');
    done.say(`${call} is now an organiser. They see the Organiser link the next time they load the site.`);
  };

  return (
    <section>
      <h1 tabIndex={-1}>Organisers</h1>
      <p className="lead">Organisers can look after accounts and issue recovery codes. Every change is recorded with a reason that all organisers can read.</p>
      <Done {...done} />
      <LoadState data={data} error={error} />
      {data ? (
        <>
          <div className="tablewrap" tabIndex={0} role="region" aria-label="Organisers">
            <table className="table table--plain">
              <thead>
                <tr>
                  <th scope="col">Callsign</th>
                  <th scope="col">Change</th>
                  <th scope="col">Status</th>
                  <th scope="col">Since</th>
                  <th scope="col">Added by</th>
                </tr>
              </thead>
              <tbody>
                {data.organisers.map((o) => (
                  <tr key={o.id}>
                    <th scope="row" className="mono">
                      {o.callsign}
                      {o.isSelf ? ' (you)' : ''}
                    </th>
                    <td>
                      {o.isSelf && !data.canStepDown ? (
                        <span className="small">See below</span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn--danger"
                          aria-expanded={removing?.id === o.id}
                          onClick={(e) => {
                            opener.current = e.currentTarget;
                            setRemoving(removing?.id === o.id ? null : o);
                          }}
                        >
                          {o.isSelf ? 'Give up my role' : `Remove ${o.callsign}`}
                        </button>
                      )}
                    </td>
                    <td>{o.status === 'active' ? 'Active' : 'Suspended - cannot use the area'}</td>
                    <td>{utc(o.grantedAt, false)}</td>
                    <td>{o.grantedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.canStepDown ? null : (
            <p className="small">You are the only active organiser. Add another before giving up your role, or use the command line.</p>
          )}
          {removing ? (
            <ActionForm
              key={removing.id}
              title={removing.isSelf ? 'Give up my role' : `Remove ${removing.callsign}`}
              submitLabel={removing.isSelf ? 'Give up my role' : `Remove ${removing.callsign} as organiser`}
              danger
              onSubmit={(v) => remove(removing, v)}
              onCancel={() => {
                opener.current?.focus();
                setRemoving(null);
              }}
            >
              <p>
                {removing.isSelf
                  ? 'You lose access to the organiser area straight away. You stay signed in as a player. Another organiser can add you again.'
                  : `${removing.callsign} loses access to the organiser area straight away. Their account and contacts stay as they are.`}
              </p>
            </ActionForm>
          ) : null}
          <h2 className="h3">Add an organiser</h2>
          <Action
            label="Add an organiser"
            title="Add an organiser"
            submitLabel="Add organiser"
            ownKey
            onSubmit={add}
            fields={
              <>
                <label htmlFor="add-organiser">Their callsign</label>
                <input
                  id="add-organiser"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  value={callsign}
                  onChange={(e) => setCallsign(e.target.value)}
                  maxLength={20}
                  required
                />
              </>
            }
          >
            <p>
              They will be able to see every account, suspend, restore and delete accounts, issue recovery codes, set fog handicaps, and add and remove
              organisers, including you. Only add someone you trust. They must be registered and have an access key.
            </p>
          </Action>
        </>
      ) : null}
    </section>
  );
}
