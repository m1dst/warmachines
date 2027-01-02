/** Plain words for what the organiser pages show (spec 020). */
import type { FogHandicap, OrganiserAccountSummary } from '@war-machines/shared';

export const HANDICAP_WORDS: Record<FogHandicap, string> = { fog: 'Fog handicap', thick: 'Thick fog handicap' };

/** The account's name on a page: its callsign, or what is left of a deleted one. */
export const nameOf = (a: { id: number; callsign: string | null }) => a.callsign ?? `Deleted player (account ${a.id})`;

/** Everything worth noticing about an account, as text (FR-2012). */
export function labelsOf(a: OrganiserAccountSummary): string[] {
  return [
    ...(a.organiser ? ['Organiser'] : []),
    ...(a.noKey ? ['No access key yet'] : []),
    ...(a.deletionRequestedAt ? ['Deletion requested'] : []),
    ...(a.handicap ? [HANDICAP_WORDS[a.handicap]] : []),
  ];
}

export const STATUS_WORDS = { active: 'Active', suspended: 'Suspended', deleted: 'Deleted' } as const;

const ACTIONS: Record<string, string> = {
  'player.suspended': 'Suspended',
  'player.reinstated': 'Restored',
  'player.handicap_set': 'Fog handicap set',
  'player.handicap_removed': 'Fog handicap removed',
  'player.deleted': 'Account deleted',
  'sessions.revoked': 'Signed out everywhere',
  'recovery.issued': 'Recovery code issued',
  'alias.added': 'Alias added',
  'alias.revoked': 'Alias revoked',
  'organiser.granted': 'Made an organiser',
  'organiser.removed': 'Organiser role removed',
  'game.create': 'Month created',
  'game.finalise': 'Month finalised',
  'game.fleet_inspected': 'Fleet viewed',
  'game.load': 'Log loaded for members',
  'game.rebuild': 'Results recalculated',
  'game.regenerate': 'Fleet placed again',
  'game.replace': 'Game replaced',
  'game.set_bands': 'Bands changed',
  'game.set_locator_rule': 'Locator rule changed',
  'game.set_modes': 'Modes changed',
  'qso.removed': 'Contacts removed from a log',
  'settings.changed': 'Club setting changed',
  'allowlist.added': 'Added to the club list',
  'allowlist.removed': 'Removed from the club list',
  'retention.applied': 'Old contacts removed',
  'restore.completed': 'Backup restored',
};
export const actionWords = (action: string) => ACTIONS[action] ?? 'Other change';
