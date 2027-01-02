/**
 * Organiser actions as the site may show them (spec 020, research R5). The audit log also holds fleet
 * commitments, rules, file names, lists of callsigns and callsigns of accounts since deleted, so this
 * is the only reader for the organiser area and it passes on an allowlist: when, who, which action,
 * which account or month, and the reason.
 */
import { isGameId, isoUtc, type OrganiserAction } from '@war-machines/shared';
import { actorLabel } from './organisers.js';

const ACCOUNT_ACTIONS = new Set([
  'player.suspended',
  'player.reinstated',
  'player.handicap_set',
  'player.handicap_removed',
  'player.deleted',
  'sessions.revoked',
  'recovery.issued',
  'alias.added',
  'alias.revoked',
  'organiser.granted',
  'organiser.removed',
]);
const GAME_ACTIONS = new Set([
  'game.create',
  'game.finalise',
  'game.fleet_inspected',
  'game.load',
  'game.rebuild',
  'game.regenerate',
  'game.replace',
  'game.set_bands',
  'game.set_locator_rule',
  'game.set_modes',
  'qso.removed',
]);
const CLUB_ACTIONS = new Set(['settings.changed', 'allowlist.added', 'allowlist.removed', 'retention.applied', 'restore.completed']);

interface Row {
  at: number;
  actor: string;
  action: string;
  subject: string | null;
  note: string | null;
  names_member: number;
  id: number | null;
  callsign: string | null;
  status: string | null;
  by_callsign: string | null;
  by_status: string | null;
}

// The account: by id where the entry has one, otherwise by callsign, and then only if that account
// existed when the entry was written. A freed callsign may have a new owner.
const SELECT = `
  SELECT a.at, a.actor, a.action, a.subject, json_extract(a.details_json, '$.note') AS note,
         a.action = 'qso.removed' AS names_member,
         p.id, p.callsign, p.status, b.callsign AS by_callsign, b.status AS by_status
    FROM audit_log a
    LEFT JOIN players p ON p.id = COALESCE(
           json_extract(a.details_json, '$.playerId'),
           CASE WHEN a.subject LIKE 'player:%' THEN CAST(substr(a.subject, 8) AS INTEGER) END,
           (SELECT x.id FROM players x
             WHERE x.callsign = CASE a.action WHEN 'qso.removed' THEN json_extract(a.details_json, '$.callsign') ELSE a.subject END AND x.created_at <= a.at))
    LEFT JOIN players b ON a.actor LIKE 'organiser:%' AND b.id = CAST(substr(a.actor, 11) AS INTEGER)`;

function toAction(r: Row): OrganiserAction {
  const about = ACCOUNT_ACTIONS.has(r.action) ? 'account' : GAME_ACTIONS.has(r.action) ? 'game' : CLUB_ACTIONS.has(r.action) ? 'club' : null;
  const gone = r.id === null || r.status === 'deleted';
  // A reason given while the account existed may name its callsign. The deletion's own may not (FR-2017).
  const withheld = about === null || ((about === 'account' || r.names_member === 1) && gone && r.action !== 'player.deleted');
  return {
    at: isoUtc(r.at),
    by: actorLabel(r.actor, r.by_callsign, r.by_status),
    action: about === null ? 'other' : r.action,
    account: about === 'account' && r.id !== null ? { id: r.id, callsign: gone ? null : r.callsign } : null,
    gameId: about === 'game' && r.subject !== null && isGameId(r.subject) ? r.subject : null,
    reason: withheld || typeof r.note !== 'string' || r.note === '' ? null : r.note,
  };
}

// `substr(a.actor, 1, 9) = 'organiser'` must stay literal text, or the partial indexes are not used (R9).

/** The newest organiser actions, from the site and the command line. */
export async function recentActions(db: D1Database, limit: number): Promise<OrganiserAction[]> {
  const { results } = await db.prepare(`${SELECT} WHERE substr(a.actor, 1, 9) = 'organiser' ORDER BY a.at DESC, a.id DESC LIMIT ?1`).bind(limit).all<Row>();
  return results.map(toAction);
}

/** The newest organiser actions on one account. */
export async function accountHistory(db: D1Database, account: { id: number; callsign: string; status: string }, limit: number): Promise<OrganiserAction[]> {
  // A deleted account's earlier entries still have its old callsign as their subject, which nothing
  // else knows any more, so they are found by id among all organiser actions.
  const candidates = account.status === 'deleted' ? '' : "AND a.subject IN (?3, 'player:' || ?1)";
  const { results } = await db
    .prepare(
      `${SELECT} WHERE substr(a.actor, 1, 9) = 'organiser' ${candidates} AND p.id = ?1 AND a.action <> 'qso.removed'
        ORDER BY a.at DESC, a.id DESC LIMIT ?2`,
    )
    .bind(...(candidates ? [account.id, limit, account.callsign] : [account.id, limit]))
    .all<Row>();
  return results.map(toAction);
}
