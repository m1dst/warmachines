/**
 * What can be done to an account, once, for the command line (`scripts/admin.ts`) and the organiser
 * area (spec 020, FR-2015). No HTTP and no wording here: callers turn an outcome into an answer.
 *
 * Every change is one D1 batch whose first statement is its audit entry, with the condition for the
 * change inside it (research R3). If the account or the organiser's role changed since it was read,
 * the whole batch rolls back, so there is never a change without an entry or an entry without a change.
 */
import { formatAccessKey, type AccountStatus, type FogHandicap, type OrganiserRefusal } from '@war-machines/shared';
import { generateSecretRaw, recoveryCodeVerifier } from '../auth/crypto.js';

export const RECOVERY_TTL_SECONDS = 72 * 3600;

/** Who acts: the command line (the club's hosting account), or an organiser on the site. */
export type Actor = { kind: 'cli' } | { kind: 'site'; playerId: number };

/** The audit log's name for an actor. Never a callsign: it would outlive a deleted organiser's account. */
export function actorName(actor: Actor): string {
  return actor.kind === 'cli' ? 'organiser' : `organiser:${actor.playerId}`;
}

/**
 * `actor`: the organiser no longer has the role. `not_found`: no such account. `names_member`: the
 * reason for a deletion contains a callsign of the member.
 */
export type Refusal = OrganiserRefusal | 'actor' | 'not_found' | 'names_member';
export type Refused = { result: 'refused'; reason: Refusal };
export type Outcome<Changed = object, Unchanged = object> = ({ result: 'changed' } & Changed) | ({ result: 'unchanged' } & Unchanged) | Refused;

export interface ChangeOptions {
  /** Unix seconds. */
  now: number;
  actor: Actor;
  /** Stored as the audit entry's `note`. Required on the site (the route checks), optional on the command line. */
  reason?: string | undefined;
  /**
   * The last check before the change, after every rule has passed: throws to stop it. The site asks for
   * the organiser's own key here, so a change that would be refused anyway costs no attempt (research R7).
   */
  confirm?: (() => Promise<void>) | undefined;
}

/** SQL that must be true for a change to happen, with its values for anonymous `?` placeholders. */
export interface Condition {
  text: string;
  params: (string | number | null)[];
}

interface GuardedEntry {
  now: number;
  actor: Actor;
  action: string;
  subject: string;
  details: Record<string, unknown>;
  condition: Condition;
}

/**
 * Runs `statements` and their audit entry as one batch, only if `condition` holds when it runs. For
 * an organiser on the site it must also hold that they still have the role and are active. Returns
 * false, having changed nothing, when a condition did not hold.
 */
export async function guardedBatch(db: D1Database, entry: GuardedEntry, statements: D1PreparedStatement[]): Promise<boolean> {
  const { actor, condition } = entry;
  const stillOrganiser: Condition =
    actor.kind === 'cli'
      ? { text: '1', params: [] }
      : {
          text: "EXISTS (SELECT 1 FROM organisers o JOIN players op ON op.id = o.player_id WHERE o.player_id = ? AND op.status = 'active')",
          params: [actor.playerId],
        };
  // When the conditions fail the action is NULL, which the column refuses: everything rolls back.
  const audit = db
    .prepare(
      `INSERT INTO audit_log (at, actor, action, subject, details_json)
       VALUES (?, ?, (SELECT ? WHERE (${stillOrganiser.text}) AND (${condition.text})), ?, ?)`,
    )
    .bind(entry.now, actorName(actor), entry.action, ...stillOrganiser.params, ...condition.params, entry.subject, JSON.stringify(entry.details));
  try {
    await db.batch([audit, ...statements]);
    return true;
  } catch (e) {
    if (/NOT NULL constraint failed: audit_log\.action/i.test(String(e))) return false;
    throw e;
  }
}

interface Target {
  id: number;
  callsign: string;
  status: AccountStatus;
  deletion_requested_at: number | null;
  fog_handicap: FogHandicap | null;
  /** 1 while the account has the organiser role, also when suspended. */
  organiser: number;
  /** Sessions not revoked. Expired ones count, as they always have in the audit log. */
  sessions: number;
  /** Sessions that still sign someone in. */
  live_sessions: number;
}

interface Plan<Changed, Unchanged> {
  /** What the account allows now: null to go ahead. */
  check: (t: Target) => Refused | ({ result: 'unchanged' } & Unchanged) | null;
  /** The same rule as `check`, for the moment the batch runs. */
  condition: (t: Target) => Condition;
  action: (t: Target) => string;
  subject?: (t: Target) => string;
  details: (t: Target) => Record<string, unknown>;
  statements: (t: Target) => D1PreparedStatement[];
  changed: (t: Target) => Changed;
}

export const refused = (reason: Refusal): Refused => ({ result: 'refused', reason });

function readTarget(db: D1Database, playerId: number, now: number): Promise<Target | null> {
  return db
    .prepare(
      `SELECT p.id, p.callsign, p.status, p.deletion_requested_at, p.fog_handicap,
              EXISTS (SELECT 1 FROM organisers o WHERE o.player_id = p.id) AS organiser,
              (SELECT COUNT(*) FROM sessions s WHERE s.player_id = p.id AND s.revoked_at IS NULL) AS sessions,
              (SELECT COUNT(*) FROM sessions s WHERE s.player_id = p.id AND s.revoked_at IS NULL AND s.expires_at > ?2) AS live_sessions
         FROM players p WHERE p.id = ?1`,
    )
    .bind(playerId, now)
    .first<Target>();
}

/** Whether the actor may still act: the command line always, an organiser while active and in the role. */
export async function actorHasRole(db: D1Database, actor: Actor): Promise<boolean> {
  if (actor.kind === 'cli') return true;
  const row = await db
    .prepare("SELECT 1 AS ok FROM organisers o JOIN players p ON p.id = o.player_id WHERE o.player_id = ?1 AND p.status = 'active'")
    .bind(actor.playerId)
    .first();
  return row !== null;
}

/**
 * Reads the account, checks it, and makes the change. If the account changed in between, reads it
 * again and answers for its new state. `protectOrganisers`: on the site, not for an account that has
 * the organiser role (FR-2009).
 */
async function perform<Changed extends object, Unchanged extends object>(
  db: D1Database,
  playerId: number,
  o: ChangeOptions,
  protectOrganisers: boolean,
  plan: Plan<Changed, Unchanged>,
): Promise<Outcome<Changed, Unchanged>> {
  const onSite = o.actor.kind === 'site';
  for (let attempt = 0; attempt < 3; attempt++) {
    const t = await readTarget(db, playerId, o.now);
    if (!t) return refused('not_found');
    // FR-2008: an organiser changes nothing about their own account here.
    if (o.actor.kind === 'site' && o.actor.playerId === playerId) return refused('self');
    if (!(await actorHasRole(db, o.actor))) return refused('actor');
    if (onSite && protectOrganisers && t.organiser) return refused('target_organiser');
    const stop = plan.check(t);
    if (stop) return stop;
    if (attempt === 0) await o.confirm?.();
    const rule = plan.condition(t);
    const condition: Condition =
      onSite && protectOrganisers
        ? { text: `(${rule.text}) AND NOT EXISTS (SELECT 1 FROM organisers WHERE player_id = ?)`, params: [...rule.params, playerId] }
        : rule;
    const details = { ...plan.details(t), ...(o.reason === undefined ? {} : { note: o.reason }) };
    const subject = plan.subject?.(t) ?? t.callsign;
    if (await guardedBatch(db, { now: o.now, actor: o.actor, action: plan.action(t), subject, details, condition }, plan.statements(t)))
      return { result: 'changed', ...plan.changed(t) };
  }
  throw new Error('The account kept changing while it was being updated');
}

const hasStatus = (playerId: number, status: AccountStatus): Condition => ({
  text: 'EXISTS (SELECT 1 FROM players WHERE id = ? AND status = ?)',
  params: [playerId, status],
});
const notDeleted = (playerId: number): Condition => ({
  text: "EXISTS (SELECT 1 FROM players WHERE id = ? AND status <> 'deleted')",
  params: [playerId],
});

const revokeSessions = (db: D1Database, playerId: number, now: number) =>
  db.prepare('UPDATE sessions SET revoked_at = ?2 WHERE player_id = ?1 AND revoked_at IS NULL').bind(playerId, now);

/** Ends every session and stops sign-in. Live leaderboards leave the player out. */
export function suspendAccount(db: D1Database, playerId: number, o: ChangeOptions): Promise<Outcome<{ sessionsRevoked: number }>> {
  return perform(db, playerId, o, true, {
    check: (t) => (t.status === 'deleted' ? refused('deleted') : t.status === 'suspended' ? { result: 'unchanged' } : null),
    condition: () => hasStatus(playerId, 'active'),
    action: () => 'player.suspended',
    details: (t) => ({ playerId, sessionsRevoked: t.sessions }),
    statements: () => [
      db.prepare("UPDATE players SET status = 'suspended', updated_at = ?2 WHERE id = ?1").bind(playerId, o.now),
      revokeSessions(db, playerId, o.now),
    ],
    changed: (t) => ({ sessionsRevoked: t.sessions }),
  });
}

/** Lets a suspended player sign in again with the key they had. No session comes back. */
export function restoreAccount(db: D1Database, playerId: number, o: ChangeOptions): Promise<Outcome> {
  return perform(db, playerId, o, false, {
    check: (t) => (t.status === 'suspended' ? null : refused(t.status === 'deleted' ? 'deleted' : 'not_suspended')),
    condition: () => hasStatus(playerId, 'suspended'),
    action: () => 'player.reinstated',
    details: () => ({ playerId }),
    statements: () => [db.prepare("UPDATE players SET status = 'active', updated_at = ?2 WHERE id = ?1").bind(playerId, o.now)],
    changed: () => ({}),
  });
}

/** Ends every session; the key still works. The command line records it even when nobody was signed in. */
export function signOutEverywhere(db: D1Database, playerId: number, o: ChangeOptions): Promise<Outcome<{ sessionsRevoked: number }>> {
  const always = o.actor.kind === 'cli';
  return perform(db, playerId, o, true, {
    check: (t) => (t.status === 'deleted' ? refused('deleted') : !always && t.live_sessions === 0 ? { result: 'unchanged' } : null),
    condition: () =>
      always
        ? notDeleted(playerId)
        : { text: 'EXISTS (SELECT 1 FROM sessions WHERE player_id = ? AND revoked_at IS NULL AND expires_at > ?)', params: [playerId, o.now] },
    action: () => 'sessions.revoked',
    details: (t) => ({ playerId, count: t.sessions }),
    statements: () => [revokeSessions(db, playerId, o.now)],
    changed: (t) => ({ sessionsRevoked: t.sessions }),
  });
}

type HandicapChange = { from: FogHandicap | null; to: FogHandicap | null };

/** Sets, changes or (with null) removes a fog handicap (spec 018). Changes what is shown, never a result. */
export function setFogHandicap(db: D1Database, playerId: number, to: FogHandicap | null, o: ChangeOptions): Promise<Outcome<HandicapChange, HandicapChange>> {
  return perform<HandicapChange, HandicapChange>(db, playerId, o, false, {
    check: (t) => (t.status === 'deleted' ? refused('deleted') : t.fog_handicap === to ? { result: 'unchanged', from: to, to } : null),
    condition: (t) => ({
      text: "EXISTS (SELECT 1 FROM players WHERE id = ? AND status <> 'deleted' AND fog_handicap IS ?)",
      params: [playerId, t.fog_handicap],
    }),
    action: () => (to ? 'player.handicap_set' : 'player.handicap_removed'),
    details: (t) => (to ? { playerId, from: t.fog_handicap, to } : { playerId, from: t.fog_handicap }),
    statements: () => [
      db.prepare('UPDATE players SET fog_handicap = ?2, fog_handicap_set_at = ?3, updated_at = ?4 WHERE id = ?1').bind(playerId, to, to ? o.now : null, o.now),
    ],
    changed: (t) => ({ from: t.fog_handicap, to }),
  });
}

/**
 * Issues a one-time recovery code: replaces earlier unused ones and ends every session. Only its
 * verifier is stored; `recoveryCode` exists nowhere else, so show it once and never log it (FR-2018).
 */
export async function issueRecoveryCode(
  db: D1Database,
  playerId: number,
  o: ChangeOptions,
): Promise<Outcome<{ recoveryCode: string; expiresAt: number; sessionsRevoked: number }>> {
  const raw = generateSecretRaw();
  const verifier = await recoveryCodeVerifier(raw);
  if (!verifier) throw new Error('Failed to derive recovery verifier');
  const expiresAt = o.now + RECOVERY_TTL_SECONDS;
  return perform(db, playerId, o, true, {
    check: (t) => (t.status === 'deleted' ? refused('deleted') : t.status === 'suspended' ? refused('not_active') : null),
    condition: () => hasStatus(playerId, 'active'),
    action: () => 'recovery.issued',
    details: (t) => ({ playerId, expiresAt, sessionsRevoked: t.sessions }),
    statements: () => [
      db
        .prepare("UPDATE credentials SET revoked_at = ?2 WHERE player_id = ?1 AND kind = 'recovery_code' AND used_at IS NULL AND revoked_at IS NULL")
        .bind(playerId, o.now),
      db
        .prepare(
          "INSERT INTO credentials (player_id, kind, verifier, created_at, created_by, expires_at) VALUES (?1, 'recovery_code', ?2, ?3, 'organiser', ?4)",
        )
        .bind(playerId, verifier, o.now, expiresAt),
      revokeSessions(db, playerId, o.now),
    ],
    changed: (t) => ({ recoveryCode: formatAccessKey(raw), expiresAt, sessionsRevoked: t.sessions }),
  });
}

export interface StoredCounts {
  qsos: number;
  imports: number;
  /** Standings in finalised months, which are kept. */
  finalised: number;
  /** Results in unfinished months, which are removed. */
  open: number;
}

/** What deleting the account would remove and keep. */
export async function storedCounts(db: D1Database, playerId: number): Promise<StoredCounts> {
  const row = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM qsos WHERE player_id = ?1) AS qsos,
              (SELECT COUNT(*) FROM imports WHERE player_id = ?1) AS imports,
              (SELECT COUNT(*) FROM games g CROSS JOIN game_results r ON r.game_id = g.id AND r.player_id = ?1 WHERE g.finalised_at IS NOT NULL) AS finalised,
              (SELECT COUNT(*) FROM games g CROSS JOIN game_results r ON r.game_id = g.id AND r.player_id = ?1 WHERE g.finalised_at IS NULL) AS open`,
    )
    .bind(playerId)
    .first<StoredCounts>();
  return row ?? { qsos: 0, imports: 0, finalised: 0, open: 0 };
}

/**
 * C-14 deletion: removes personal data, anonymises the row and keeps completed standings. The
 * audit entry names the account by id only: the log must not keep the deleted callsign, so a reason
 * that contains it or any alias is refused, however it is written (research R5).
 */
export async function deleteAccount(
  db: D1Database,
  playerId: number,
  o: ChangeOptions,
): Promise<Outcome<{ anonymisedCallsign: string; qsosDeleted: number; standingsKept: number }>> {
  const counts = await storedCounts(db, playerId);
  const plain = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const reason = plain(o.reason ?? '');
  const { results: aliases } = reason
    ? await db.prepare('SELECT callsign FROM player_aliases WHERE player_id = ?1').bind(playerId).all<{ callsign: string }>()
    : { results: [] };
  const namesMember = (callsign: string) => [callsign, ...aliases.map((a) => a.callsign)].some((name) => reason.includes(plain(name)));
  const anon = `DELETED-${playerId}`;
  const remove = (text: string) => db.prepare(text).bind(playerId);
  return perform(db, playerId, o, true, {
    check: (t) => (t.status === 'deleted' ? refused('deleted') : namesMember(t.callsign) ? refused('names_member') : null),
    condition: () => notDeleted(playerId),
    action: () => 'player.deleted',
    subject: () => `player:${playerId}`,
    details: (t) => ({ requestedAt: t.deletion_requested_at, qsosDeleted: counts.qsos, standingsKept: counts.finalised }),
    statements: () => [
      remove('DELETE FROM credentials WHERE player_id = ?1'),
      remove('DELETE FROM sessions WHERE player_id = ?1'),
      remove('DELETE FROM import_batches WHERE import_id IN (SELECT id FROM imports WHERE player_id = ?1)'),
      remove('DELETE FROM imports WHERE player_id = ?1'),
      remove('DELETE FROM qsos WHERE player_id = ?1'),
      remove('DELETE FROM player_aliases WHERE player_id = ?1'),
      remove('DELETE FROM organisers WHERE player_id = ?1'),
      remove('DELETE FROM game_results WHERE player_id = ?1 AND game_id IN (SELECT id FROM games WHERE finalised_at IS NULL)'),
      // Certificates go with the account (spec 016); the standings row stays as "Deleted player".
      remove('UPDATE game_results SET certificate_json = NULL WHERE player_id = ?1'),
      // A deleted player keeps no fog handicap (spec 018); finalised months keep their own snapshot.
      db
        .prepare(
          "UPDATE players SET status = 'deleted', callsign = ?2, display_name = NULL, fog_handicap = NULL, fog_handicap_set_at = NULL, updated_at = ?3 WHERE id = ?1",
        )
        .bind(playerId, anon, o.now),
    ],
    changed: () => ({ anonymisedCallsign: anon, qsosDeleted: counts.qsos, standingsKept: counts.finalised }),
  });
}
