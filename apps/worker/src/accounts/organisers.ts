/**
 * The organiser role (spec 020, FR-2001 to FR-2006): who holds it, and giving and removing it. Used
 * by the site and the command line. A role counts only while its player is active (research R1).
 */
import { isoUtc, type AccountStatus, type OrganiserList } from '@war-machines/shared';
import { actorHasRole, actorName, guardedBatch, refused, type ChangeOptions, type Outcome } from './actions.js';

export async function isActiveOrganiser(db: D1Database, playerId: number): Promise<boolean> {
  return actorHasRole(db, { kind: 'site', playerId });
}

/** Turns an audit actor (or `granted_by`) into words: a callsign, "Command line" or "Deleted player". */
export function actorLabel(actor: string, callsign: string | null, status: string | null): string {
  if (actor === 'organiser') return 'Command line';
  return callsign !== null && status !== 'deleted' ? callsign : 'Deleted player';
}

/** Everyone with the role, the longest-serving first. Suspended holders are listed: they still have it. */
export async function listOrganisers(db: D1Database): Promise<Omit<OrganiserList['organisers'][number], 'isSelf'>[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.callsign, p.status, o.granted_at, o.granted_by, g.callsign AS by_callsign, g.status AS by_status
         FROM organisers o JOIN players p ON p.id = o.player_id
         LEFT JOIN players g ON o.granted_by LIKE 'organiser:%' AND g.id = CAST(substr(o.granted_by, 11) AS INTEGER)
        ORDER BY o.granted_at, p.callsign`,
    )
    .all<{
      id: number;
      callsign: string;
      status: AccountStatus;
      granted_at: number;
      granted_by: string;
      by_callsign: string | null;
      by_status: string | null;
    }>();
  return results.map((r) => ({
    id: r.id,
    callsign: r.callsign,
    status: r.status,
    grantedAt: isoUtc(r.granted_at),
    grantedBy: actorLabel(r.granted_by, r.by_callsign, r.by_status),
  }));
}

interface Member {
  id: number;
  callsign: string;
  status: AccountStatus;
  has_key: number;
  organiser: number;
  /** Other active organisers. */
  others: number;
}

const LIVE_KEY = "SELECT 1 FROM credentials k WHERE k.player_id = p.id AND k.kind = 'access_key' AND k.revoked_at IS NULL";
const OTHER_ACTIVE = "FROM organisers o JOIN players op ON op.id = o.player_id WHERE op.status = 'active' AND o.player_id <>";

function readMember(db: D1Database, playerId: number): Promise<Member | null> {
  return db
    .prepare(
      `SELECT p.id, p.callsign, p.status, EXISTS (${LIVE_KEY}) AS has_key,
              EXISTS (SELECT 1 FROM organisers o WHERE o.player_id = p.id) AS organiser,
              (SELECT COUNT(*) ${OTHER_ACTIVE} p.id) AS others
         FROM players p WHERE p.id = ?1`,
    )
    .bind(playerId)
    .first<Member>();
}

const BUSY = 'The organisers kept changing while one was being updated';

/** Makes an active member with an access key an organiser. */
export async function grantOrganiser(db: D1Database, playerId: number, o: ChangeOptions): Promise<Outcome> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const m = await readMember(db, playerId);
    if (!(await actorHasRole(db, o.actor))) return refused('actor');
    if (!m) return refused('not_registered');
    if (m.status !== 'active') return refused(m.status === 'deleted' ? 'deleted' : 'not_active');
    if (m.organiser) return refused('already_organiser');
    if (!m.has_key) return refused('no_key');
    if (attempt === 0) await o.confirm?.();
    const entry = {
      now: o.now,
      actor: o.actor,
      action: 'organiser.granted',
      subject: m.callsign,
      details: { playerId, ...(o.reason === undefined ? {} : { note: o.reason }) },
      condition: {
        text: `EXISTS (SELECT 1 FROM players p WHERE p.id = ? AND p.status = 'active' AND EXISTS (${LIVE_KEY})
                 AND NOT EXISTS (SELECT 1 FROM organisers x WHERE x.player_id = p.id))`,
        params: [playerId],
      },
    };
    const add = db.prepare('INSERT INTO organisers (player_id, granted_at, granted_by) VALUES (?1, ?2, ?3)').bind(playerId, o.now, actorName(o.actor));
    if (await guardedBatch(db, entry, [add])) return { result: 'changed' };
  }
  throw new Error(BUSY);
}

/**
 * Removes the role; the account stays as it is. On the site another active organiser must remain
 * (FR-2003). Someone else's removal always leaves the one doing it, so only giving up your own role
 * can empty the list; the condition covers both. The command line may remove the last one.
 */
export async function removeOrganiser(db: D1Database, playerId: number, o: ChangeOptions): Promise<Outcome> {
  const onSite = o.actor.kind === 'site';
  for (let attempt = 0; attempt < 3; attempt++) {
    const m = await readMember(db, playerId);
    if (!(await actorHasRole(db, o.actor))) return refused('actor');
    if (!m) return refused('not_found');
    if (!m.organiser) return refused('not_organiser');
    if (onSite && m.others === 0) return refused('last_organiser');
    if (attempt === 0) await o.confirm?.();
    const entry = {
      now: o.now,
      actor: o.actor,
      action: 'organiser.removed',
      subject: m.callsign,
      details: { playerId, ...(o.reason === undefined ? {} : { note: o.reason }) },
      condition: {
        text: `EXISTS (SELECT 1 FROM organisers x WHERE x.player_id = ?)${onSite ? ` AND EXISTS (SELECT 1 ${OTHER_ACTIVE} ?)` : ''}`,
        params: onSite ? [playerId, playerId] : [playerId],
      },
    };
    if (await guardedBatch(db, entry, [db.prepare('DELETE FROM organisers WHERE player_id = ?1').bind(playerId)])) return { result: 'changed' };
  }
  throw new Error(BUSY);
}
