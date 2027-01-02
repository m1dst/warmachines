/**
 * SC-2003: an action on the site leaves exactly what the same command leaves. Two identical accounts,
 * one changed by `npm run admin`, the other as an organiser on the site; then every table is compared.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  deleteAccount,
  issueRecoveryCode,
  restoreAccount,
  setFogHandicap,
  signOutEverywhere,
  suspendAccount,
  type ChangeOptions,
  type Outcome,
} from '../../apps/worker/src/accounts/actions.js';
import { D1, SqlLiteral, sql } from '../lib/d1.js';
import { main as admin } from '../admin.js';

const root = mkdtempSync(join(tmpdir(), 'wm-parity-'));
const state = join(root, 'state');
const db = new D1({ target: 'local', persistTo: state });
const now = Math.floor(Date.now() / 1000);
const ORGANISER = 1;
const [OPEN, FINAL] = ['2001-02', '2001-01'];

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(Date, 'now').mockReturnValue(now * 1000); // both runs at the same moment
  await db.applyMigrations();
  const game = (id: string, finalised: number | null) =>
    sql`INSERT INTO games (id, starts_at, ends_at, submission_closes_at, rules_json, rules_hash, engine_version, fleet_seed, fleet_commitment, created_at, created_by, finalised_at)
        VALUES (${id}, 1, 2, 3, '{}', 'h', '1', 's', 'c', 1, 'system', ${finalised})`;
  await db.exec([
    sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (${ORGANISER}, 'M0ORG', 'active', 1, 1)`,
    sql`INSERT INTO organisers (player_id, granted_at, granted_by) VALUES (${ORGANISER}, 1, 'organiser')`,
    game(FINAL!, 5),
    game(OPEN!, null),
  ]);
}, 60_000);
afterAll(async () => {
  await db.close();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

let next = 100;
/** An account with something in every table a member can have rows in. */
async function seed(callsign: string): Promise<number> {
  const id = next++;
  const session = (n: number, revoked: number | null) =>
    sql`INSERT INTO sessions (player_id, token_hash, created_at, expires_at, last_seen_at, revoked_at) VALUES (${id}, ${`t${id}-${n}`}, 1, ${now + 86_400}, 1, ${revoked})`;
  const contact = (game: string, n: number) =>
    sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
        VALUES (${id}, ${game}, ${`f${n}`}, ${callsign}, 'station_callsign', 'DL1ABC', ${n}, '20m', 'FT8', 'JO31', ${`i${id}`}, ${`i${id}`}, 1)`;
  await db.exec([
    sql`INSERT INTO players (id, callsign, status, created_at, updated_at, deletion_requested_at) VALUES (${id}, ${callsign}, 'active', 1, 1, 9)`,
    sql`INSERT INTO credentials (player_id, kind, verifier, created_at) VALUES (${id}, 'access_key', ${`k${id}`}, 1)`,
    sql`INSERT INTO credentials (player_id, kind, verifier, created_at, created_by, expires_at) VALUES (${id}, 'recovery_code', ${`r${id}`}, 1, 'organiser', ${now + 60})`,
    session(1, null),
    session(2, null),
    session(3, 2),
    sql`INSERT INTO player_aliases (player_id, callsign, status, created_at) VALUES (${id}, ${`GB${id}X`}, 'approved', 1)`,
    sql`INSERT INTO imports (id, player_id, client_token, mode, batch_count, created_at, updated_at) VALUES (${`i${id}`}, ${id}, 't', 'merge', 1, 1, 1)`,
    sql`INSERT INTO import_batches (import_id, batch_index, record_count, accepted, duplicate, rejected, received_at) VALUES (${`i${id}`}, 0, 2, 2, 0, 0, 1)`,
    contact(FINAL!, 1),
    contact(OPEN!, 2),
    sql`INSERT INTO game_results (game_id, player_id, eligible_qsos, score, final_rank, certificate_json, recalculated_at) VALUES (${FINAL!}, ${id}, 1, 4, 1, '{}', 1)`,
    sql`INSERT INTO game_results (game_id, player_id, eligible_qsos, score, recalculated_at) VALUES (${OPEN!}, ${id}, 1, 4, 1)`,
  ]);
  return id;
}

/** Secrets, row ids and the actor differ by nature. */
const IGNORED = new Set(['verifier', 'token_hash', 'actor', 'at', 'id']);
/** All rows about one account in every table, with its id and callsigns made neutral. */
async function rowsAbout(id: number, callsign: string): Promise<Record<string, unknown[]>> {
  const tables = (
    await db.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%cf_%' AND name <> 'd1_migrations'",
    )
  ).map((t) => t.name);
  const out: Record<string, unknown[]> = {};
  for (const table of tables) {
    const rows = await db.query(sql`SELECT * FROM ${new SqlLiteral(table)} ORDER BY rowid`);
    const mine = rows.filter((r) => {
      if (table === 'players') return r.id === id;
      if ('player_id' in r) return r.player_id === id;
      const text = JSON.stringify(r);
      return text.includes(callsign) || text.includes(`"i${id}"`) || text.includes(`player:${id}"`) || text.includes(`\\"playerId\\":${id},`);
    });
    if (!mine.length) continue;
    out[table] = mine.map(
      (r) =>
        JSON.parse(
          JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => !IGNORED.has(k))))
            .replaceAll(callsign, 'CALL')
            .replace(new RegExp(`\\b(i|GB|DELETED-|player:)?${id}(?=X|\\b)`, 'g'), (_m, p: string | undefined) => (p ? `${p}0` : '0')),
        ) as unknown,
    );
  }
  return out;
}

let pair = 0;
/** Seeds two accounts, runs `commands` on one and `acts` on the other, and expects the same rows. */
async function same(commands: (call: string) => string[][], acts: ((db: D1Database, id: number, o: ChangeOptions) => Promise<Outcome>)[]) {
  const letter = String.fromCharCode(65 + pair++);
  const [cli, site] = [`M0CL${letter}`, `M0ST${letter}`];
  const [cliId, siteId] = [await seed(cli), await seed(site)];
  expect(await rowsAbout(siteId, site)).toEqual(await rowsAbout(cliId, cli));
  for (const argv of commands(cli)) expect((await admin([...argv, '--note', 'a reason', '--persist-to', state])).exitCode, argv.join(' ')).toBe(0);
  const binding = await db.binding();
  for (const act of acts) {
    const done = await act(binding, siteId, { now, actor: { kind: 'site', playerId: ORGANISER }, reason: 'a reason' });
    expect(done.result).toBe('changed');
  }
  const [a, b] = [await rowsAbout(cliId, cli), await rowsAbout(siteId, site)];
  expect(a.audit_log).toHaveLength(acts.length); // the comparison does see the entries
  return { cli: a, site: b };
}

describe('the site does what the command line does', () => {
  it('recovery codes', async () => {
    const r = await same((call) => [['recovery', 'issue', call]], [issueRecoveryCode]);
    expect(r.site).toEqual(r.cli);
  }, 60_000);

  it('suspending', async () => {
    const r = await same((call) => [['player', 'suspend', call]], [suspendAccount]);
    expect(r.site).toEqual(r.cli);
  }, 60_000);

  it('restoring', async () => {
    const r = await same(
      (call) => [
        ['player', 'suspend', call],
        ['player', 'unsuspend', call],
      ],
      [suspendAccount, restoreAccount],
    );
    expect(r.site).toEqual(r.cli);
  }, 60_000);

  it('deletion, apart from the reason, which the command line does not keep', async () => {
    const r = await same((call) => [['player', 'delete', call, '--confirm', call]], [deleteAccount]);
    const entry = (rows: Record<string, unknown[]>) => rows.audit_log![0] as { details_json: string };
    expect(JSON.parse(entry(r.site).details_json)).toEqual({ ...JSON.parse(entry(r.cli).details_json), note: 'a reason' });
    expect({ ...r.site, audit_log: null }).toEqual({ ...r.cli, audit_log: null });
    expect(Object.keys(r.site).sort()).toEqual(['audit_log', 'game_results', 'players']); // everything else is gone
  }, 60_000);

  it('setting, changing and removing a fog handicap', async () => {
    const command = (value: string) => (call: string) => ['player', 'handicap', call, value];
    const steps = (['thick', 'fog', null] as const).map((v) => (d: D1Database, id: number, o: ChangeOptions) => setFogHandicap(d, id, v, o));
    for (const n of [1, 2, 3]) {
      const r = await same((call) => ['thick', 'fog', 'none'].slice(0, n).map((v) => command(v)(call)), steps.slice(0, n));
      expect(r.site).toEqual(r.cli);
    }
  }, 60_000);

  it('signing out everywhere', async () => {
    const r = await same((call) => [['sessions', 'revoke', call]], [signOutEverywhere]);
    expect(r.site).toEqual(r.cli);
  }, 60_000);
});
