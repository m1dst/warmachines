/** What an organiser can do to an account, or why not (spec 020). The server checks every rule again. */
import type { OrganiserAccount } from '@war-machines/shared';
import { nameOf } from './words.js';

/** Why some or all actions are missing, or null. */
function whyNot(a: OrganiserAccount): string | null {
  if (a.status === 'deleted') return 'This account has been deleted. Nothing can be changed.';
  if (a.isSelf) return 'This is your own account. Another organiser or the command line can change it.';
  if (a.organiser) return `${nameOf(a)} is an organiser. Remove the role first, on the Organisers page.`;
  return null;
}

export function AccountActions({ a }: { a: OrganiserAccount }) {
  const why = whyNot(a);
  return why ? (
    <>
      <h2 className="h3">Actions</h2>
      <p>{why}</p>
    </>
  ) : null;
}
