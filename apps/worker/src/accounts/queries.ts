/**
 * What the organiser area reads about accounts (spec 020, FR-2012, FR-2013, FR-2019). Never a
 * verifier, a token, a contact, the fleet or an unfinished result (FR-2021, FR-2022).
 */
import { isoUtc, type AccountStatus, type AttentionGroup, type FogHandicap, type OrganiserAccount, type OrganiserAccountSummary } from '@war-machines/shared';
import { storedCounts } from './actions.js';
import { accountHistory } from './history.js';

export const PAGE_SIZE = 25;
const NEWEST = 50;
const ATTENTION_MAX = 50;
const CLAIM_DAYS = 14;

const isoOrNull = (t: number | null) => (t === null ? null : isoUtc(t));

interface SummaryRow {
  id: number;
  callsign: string;
  status: AccountStatus;
  created_at: number;
  deletion_requested_at: number | null;
  fog_handicap: FogHandicap | null;
  last_seen_at: number | null;
  contacts: number;
  organiser: number;
  no_key: number;
}

/** Active, and never had a credential of any kind: claimable by registering (ADR-0032; the rule in claim.ts). */
const NO_KEY = "(p.status = 'active' AND NOT EXISTS (SELECT 1 FROM credentials k WHERE k.player_id = p.id))";
const ORGANISER = 'EXISTS (SELECT 1 FROM organisers o WHERE o.player_id = p.id)';

// Results are keyed by month first: starting from the few months avoids reading every player's rows.
const SUMMARY = `p.id, p.callsign, p.status, p.created_at, p.deletion_requested_at, p.fog_handicap,
  (SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.player_id = p.id) AS last_seen_at,
  (SELECT COALESCE(SUM(r.eligible_qsos), 0) FROM games g CROSS JOIN game_results r ON r.game_id = g.id AND r.player_id = p.id) AS contacts,
  ${ORGANISER} AS organiser, ${NO_KEY} AS no_key`;

function toSummary(r: SummaryRow): OrganiserAccountSummary {
  const deleted = r.status === 'deleted';
  return {
    id: r.id,
    callsign: deleted ? null : r.callsign,
    status: r.status,
    createdAt: isoUtc(r.created_at),
    lastSeenAt: isoOrNull(r.last_seen_at),
    contactsCounted: r.contacts,
    organiser: r.organiser === 1,
    noKey: r.no_key === 1,
    deletionRequestedAt: deleted ? null : isoOrNull(r.deletion_requested_at),
    handicap: r.fog_handicap,
  };
}

export const ACCOUNT_LABELS = ['organiser', 'no-key', 'deletion-requested', 'handicap'] as const;
export type AccountLabel = (typeof ACCOUNT_LABELS)[number];

export interface AccountFilter {
  /** Part of a callsign or approved alias: capitals, digits and / only, so never a LIKE wildcard. */
  q?: string | undefined;
  status?: AccountStatus | undefined;
  label?: AccountLabel | undefined;
  page: number;
}

const LABEL_SQL: Record<AccountLabel, string> = {
  organiser: ORGANISER,
  'no-key': NO_KEY,
  'deletion-requested': "(p.deletion_requested_at IS NOT NULL AND p.status <> 'deleted')",
  handicap: 'p.fog_handicap IS NOT NULL',
};

/** One page of accounts by callsign, deleted ones last. */
export async function listAccounts(db: D1Database, f: AccountFilter): Promise<{ total: number; accounts: OrganiserAccountSummary[] }> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (f.q) {
    // A deleted account's placeholder name is not a callsign, so it is never found by one.
    where.push(
      `p.status <> 'deleted' AND (p.callsign LIKE ? OR EXISTS
         (SELECT 1 FROM player_aliases a WHERE a.player_id = p.id AND a.status = 'approved' AND a.callsign LIKE ?))`,
    );
    params.push(`%${f.q}%`, `%${f.q}%`);
  }
  if (f.status) {
    where.push('p.status = ?');
    params.push(f.status);
  }
  if (f.label) where.push(LABEL_SQL[f.label]);
  const condition = where.length ? `WHERE ${where.join(' AND ')}` : '';
  // The page is chosen first, so contacts and last seen are read only for the accounts on it.
  const [count, rows] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS n FROM players p ${condition}`).bind(...params),
    db
      .prepare(
        `SELECT ${SUMMARY} FROM (SELECT p.id FROM players p ${condition} ORDER BY p.status = 'deleted', p.callsign LIMIT ? OFFSET ?) chosen
           JOIN players p ON p.id = chosen.id ORDER BY p.status = 'deleted', p.callsign`,
      )
      .bind(...params, PAGE_SIZE, (f.page - 1) * PAGE_SIZE),
  ]);
  return { total: (count!.results[0] as { n: number }).n, accounts: (rows!.results as SummaryRow[]).map(toSummary) };
}

interface AccountRow extends SummaryRow {
  fog_handicap_set_at: number | null;
  key_since: number | null;
  code_expires_at: number | null;
  devices: number;
  other_organisers: number;
  reveals: number;
}

/** One account as the organiser `viewerId` may see it, or null when there is none with this id. */
export async function getAccount(db: D1Database, id: number, viewerId: number, now: number): Promise<OrganiserAccount | null> {
  const [account, aliases, uploads, results] = await db.batch([
    db
      .prepare(
        `SELECT ${SUMMARY}, p.fog_handicap_set_at,
                (SELECT MAX(k.created_at) FROM credentials k WHERE k.player_id = p.id AND k.kind = 'access_key' AND k.revoked_at IS NULL) AS key_since,
                (SELECT MAX(k.expires_at) FROM credentials k
                  WHERE k.player_id = p.id AND k.kind = 'recovery_code' AND k.used_at IS NULL AND k.revoked_at IS NULL AND k.expires_at > ?2) AS code_expires_at,
                (SELECT COUNT(*) FROM sessions s WHERE s.player_id = p.id AND s.revoked_at IS NULL AND s.expires_at > ?2) AS devices,
                (SELECT COUNT(*) FROM organisers o JOIN players op ON op.id = o.player_id WHERE op.status = 'active' AND o.player_id <> p.id) AS other_organisers,
                p.fog_handicap = 'thick' AND p.status = 'active' AND EXISTS (
                  SELECT 1 FROM games g CROSS JOIN game_results r ON r.game_id = g.id AND r.player_id = p.id
                   WHERE g.finalised_at IS NULL AND json_extract(g.rules_json, '$.fog') IS NOT 'thick') AS reveals
           FROM players p WHERE p.id = ?1`,
      )
      .bind(id, now),
    db.prepare("SELECT callsign FROM player_aliases WHERE player_id = ?1 AND status = 'approved' ORDER BY callsign").bind(id),
    db
      .prepare(
        'SELECT created_at, records_received, records_accepted, records_duplicate, records_rejected FROM imports WHERE player_id = ?1 ORDER BY created_at DESC LIMIT ?2',
      )
      .bind(id, NEWEST),
    // Finalised months only (FR-2021): an unfinished result may be hidden by fog, and is always provisional.
    db
      .prepare(
        `SELECT g.id, r.final_rank, r.score,
                (SELECT COUNT(*) FROM game_results o WHERE o.game_id = g.id AND o.final_rank IS NOT NULL) AS operators
           FROM games g CROSS JOIN game_results r ON r.game_id = g.id AND r.player_id = ?1
          WHERE g.finalised_at IS NOT NULL ORDER BY g.starts_at DESC, g.id DESC`,
      )
      .bind(id),
  ]);
  const a = account!.results[0] as AccountRow | undefined;
  if (!a) return null;
  const [stored, history] = await Promise.all([storedCounts(db, id), accountHistory(db, a, NEWEST)]);
  const isSelf = id === viewerId;
  const organiser = a.organiser === 1;
  const active = a.status === 'active';
  const deleted = a.status === 'deleted';
  // On the site an organiser can't act on their own account or on another organiser's (FR-2008, FR-2009).
  const open = !isSelf && !organiser;
  return {
    ...toSummary(a),
    isSelf,
    aliases: (aliases!.results as { callsign: string }[]).map((x) => x.callsign),
    accessKeySince: isoOrNull(a.key_since),
    recoveryCodeExpiresAt: isoOrNull(a.code_expires_at),
    signedInDevices: a.devices,
    handicapSetAt: isoOrNull(a.fog_handicap_set_at),
    stored: { contacts: stored.qsos, uploads: stored.imports, finalStandings: stored.finalised, unfinishedResults: stored.open },
    uploads: (
      uploads!.results as { created_at: number; records_received: number; records_accepted: number; records_duplicate: number; records_rejected: number }[]
    ).map((u) => ({
      at: isoUtc(u.created_at),
      received: u.records_received,
      accepted: u.records_accepted,
      duplicate: u.records_duplicate,
      rejected: u.records_rejected,
    })),
    results: (results!.results as { id: string; final_rank: number | null; score: number; operators: number }[]).map((r) => ({
      gameId: r.id,
      rank: r.final_rank,
      operators: r.operators,
      score: r.score,
    })),
    history,
    allowed: {
      suspend: open && active,
      restore: !isSelf && a.status === 'suspended',
      signOut: open && !deleted && a.devices > 0,
      handicap: !isSelf && !deleted,
      recoveryCode: open && active,
      delete: open && !deleted,
      makeOrganiser: active && !organiser && a.key_since !== null,
      removeOrganiser: organiser && a.other_organisers > 0,
    },
    handicapRemovalReveals: a.reveals === 1,
  };
}

/** What is waiting for an organiser, worked out from existing records each time (FR-2019). */
export async function attention(db: D1Database, now: number): Promise<{ deletionRequests: AttentionGroup; noKey: AttentionGroup; claims: AttentionGroup }> {
  type Item = { id: number; callsign: string; at: number; organiser: number; total: number };
  const [deletions, noKey, claims] = await db.batch([
    db
      .prepare(
        `SELECT p.id, p.callsign, p.deletion_requested_at AS at, ${ORGANISER} AS organiser, COUNT(*) OVER () AS total
           FROM players p WHERE ${LABEL_SQL['deletion-requested']} ORDER BY at, p.callsign LIMIT ?1`,
      )
      .bind(ATTENTION_MAX),
    db
      .prepare(
        `SELECT p.id, p.callsign, p.created_at AS at, 0 AS organiser, COUNT(*) OVER () AS total FROM players p WHERE ${NO_KEY} ORDER BY p.callsign LIMIT ?1`,
      )
      .bind(ATTENTION_MAX),
    // The condition on `action` must stay literal text, or the partial index is not used (R9).
    db
      .prepare(
        `SELECT p.id, p.callsign, a.at, 0 AS organiser, COUNT(*) OVER () AS total
           FROM audit_log a JOIN players p ON p.id = CAST(substr(a.actor, 8) AS INTEGER)
          WHERE a.action = 'player.claimed' AND a.at > ?2 AND p.status = 'active' ORDER BY a.at DESC, a.id DESC LIMIT ?1`,
      )
      .bind(ATTENTION_MAX, now - CLAIM_DAYS * 86_400),
  ]);
  const group = (r: D1Result | undefined, withRole = false): AttentionGroup => {
    const items = (r?.results ?? []) as Item[];
    return {
      count: items[0]?.total ?? 0,
      accounts: items.map((i) => ({ id: i.id, callsign: i.callsign, at: isoUtc(i.at), ...(withRole ? { organiser: i.organiser === 1 } : {}) })),
    };
  };
  return { deletionRequests: group(deletions, true), noKey: group(noKey), claims: group(claims) };
}

/** How many players have a result in a month, and how many of their contacts counted. */
export async function monthCounts(db: D1Database, gameId: string): Promise<{ players: number; contacts: number }> {
  const row = await db
    .prepare('SELECT COUNT(*) AS players, COALESCE(SUM(eligible_qsos), 0) AS contacts FROM game_results WHERE game_id = ?1')
    .bind(gameId)
    .first<{ players: number; contacts: number }>();
  return row ?? { players: 0, contacts: 0 };
}
