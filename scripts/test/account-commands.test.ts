/**
 * What the account commands print, return and store, recorded before their rules moved into
 * `apps/worker/src/accounts/actions.ts` (spec 020, FR-2015). The snapshot is the command line's
 * behaviour: change it only on purpose.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { accessKeyVerifier } from '../../apps/worker/src/auth/crypto.js';
import { main as admin } from '../admin.js';
import { D1, sql } from '../lib/d1.js';

const root = mkdtempSync(join(tmpdir(), 'wm-acc-'));
const db = new D1({ target: 'local', persistTo: root });
const old = 1_700_000_000;
const later = 4_000_000_000;
let output: string[] = [];

const TABLES = ['players', 'credentials', 'sessions', 'player_aliases', 'imports', 'import_batches', 'qsos', 'game_results', 'audit_log'];

/** Times near now, generated codes and verifiers, and the temporary folder, as fixed words. */
function steady(value: unknown): unknown {
  const now = Math.floor(Date.now() / 1000);
  if (typeof value === 'number') {
    if (Math.abs(value - now) < 600) return '<now>';
    if (Math.abs(value - now - 72 * 3600) < 600) return '<now + 72 h>';
    return value;
  }
  if (typeof value === 'string') {
    if (/^\{.*\}$/.test(value)) return steady(JSON.parse(value));
    return value
      .replace(/WM-([0-9A-Z]{4}-){6}[0-9A-Z]{2}/g, '<code>')
      .replace(/sha256:[0-9a-f]{64}/g, '<verifier>')
      .replace(/20\d\d-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?( UTC|Z)?/g, '<time>');
  }
  if (Array.isArray(value)) return value.map(steady);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, steady(v)]));
  return value;
}

async function stored(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const t of TABLES) out[t] = steady(await db.query(`SELECT * FROM ${t} ORDER BY rowid`));
  return out;
}

async function run(...argv: string[]) {
  output = [];
  const r = await admin([...argv, '--persist-to', root]);
  return {
    command: argv.join(' '),
    exitCode: r.exitCode,
    data: steady(r.data),
    error: r.error,
    output: output.map((l) => steady(l.replace(/^Target:.*\n?/, ''))).filter((l) => l !== ''),
  };
}

beforeAll(async () => {
  const keep = (...a: unknown[]) => void output.push(a.map(String).join(' '));
  vi.spyOn(console, 'log').mockImplementation(keep);
  vi.spyOn(console, 'error').mockImplementation(keep);
  await db.applyMigrations();
  const key = async (c: string) => (await accessKeyVerifier(c.repeat(26)))!;
  const game = (id: string, finalised: number | null) =>
    sql`INSERT INTO games (id, starts_at, ends_at, submission_closes_at, rules_json, rules_hash, engine_version, fleet_seed, fleet_commitment, created_at, created_by, finalised_at)
        VALUES (${id}, ${old}, ${old + 1}, ${old + 2}, '{}', 'h', '1', 's', 'c', ${old}, 'system', ${finalised})`;
  const contact = (player: number, month: string, n: number) =>
    sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
        VALUES (${player}, ${month}, ${`f${n}`}, 'G4AAA', 'operator', 'DL1AA', ${old}, '20m', 'FT8', 'JO31', 'i1', 'i1', ${old})`;
  const result = (player: number, month: string, rank: number | null) =>
    sql`INSERT INTO game_results (game_id, player_id, score, recalculated_at, final_rank, certificate_json) VALUES (${month}, ${player}, 5, ${old}, ${rank}, ${rank ? 'cert' : null})`;
  await db.exec([
    sql`INSERT INTO players (id, callsign, display_name, status, created_at, updated_at, deletion_requested_at, fog_handicap, fog_handicap_set_at) VALUES
        (1, 'G4AAA', 'Ann', 'active', ${old}, ${old}, ${old}, 'fog', ${old}), (2, 'G4BBB', NULL, 'active', ${old}, ${old}, NULL, NULL, NULL), (3, 'G4GON', NULL, 'deleted', ${old}, ${old}, NULL, NULL, NULL)`,
    sql`INSERT INTO credentials (player_id, kind, verifier, created_at) VALUES (1, 'access_key', ${await key('A')}, ${old}), (2, 'access_key', ${await key('B')}, ${old})`,
    ...[1, 1, 2, 2].map(
      (p, i) => sql`INSERT INTO sessions (player_id, token_hash, created_at, expires_at, last_seen_at) VALUES (${p}, ${`h${i}`}, ${old}, ${later}, ${old})`,
    ),
    sql`INSERT INTO player_aliases (player_id, callsign, created_at) VALUES (1, 'GB0AAA', ${old})`,
    sql`INSERT INTO imports (id, player_id, client_token, mode, batch_count, created_at, updated_at) VALUES ('i1', 1, 't', 'merge', 1, ${old}, ${old})`,
    sql`INSERT INTO import_batches (import_id, batch_index, record_count, accepted, duplicate, rejected, received_at) VALUES ('i1', 0, 1, 1, 0, 0, ${old})`,
    game('2026-01', old),
    game('2026-02', null),
    contact(1, '2026-01', 1),
    contact(1, '2026-02', 2),
    contact(2, '2026-02', 3),
    result(1, '2026-01', 1),
    result(1, '2026-02', null),
    result(2, '2026-02', null),
  ]);
}, 60_000);

afterAll(async () => {
  await db.close();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const STEPS: string[][] = [
  ['player', 'suspend', 'G4BBB', '--note', 'wrong person'],
  ['player', 'suspend', 'G4BBB'],
  ['recovery', 'issue', 'G4BBB'],
  ['player', 'unsuspend', 'G4BBB', '--note', 'sorted'],
  ['player', 'reinstate', 'G4BBB'],
  ['player', 'handicap', 'G4BBB', 'thick', '--note', 'strong'],
  ['player', 'handicap', 'G4BBB', 'thick'],
  ['player', 'handicap', 'G4BBB', 'none'],
  ['player', 'handicap', 'G4BBB', 'none'],
  ['sessions', 'revoke', 'G4AAA', '--note', 'club PC'],
  ['sessions', 'revoke', 'G4AAA'],
  ['recovery', 'issue', 'G4BBB', '--note', 'lost key'],
  ['recovery', 'issue', 'G4BBB'],
  ['player', 'suspend', 'G4GON'],
  ['player', 'unsuspend', 'G4GON'],
  ['player', 'handicap', 'G4GON', 'fog'],
  ['player', 'delete', 'G4GON', '--confirm', 'G4GON'],
  ['recovery', 'issue', 'G4GON'],
  ['player', 'suspend', 'G4NOP'],
  ['sessions', 'revoke', 'G4NOP'],
  ['player', 'delete', 'G4BBB', '--yes', '--confirm', 'G4NOP'],
  ['player', 'delete', 'G4AAA', '--confirm', 'G4AAA', '--note', 'asked at the club'],
];

it('the account commands print, return and store what they always have', async () => {
  const seen = [];
  for (const step of STEPS) seen.push(await run(...step));
  expect({ steps: seen, stored: await stored() }).toMatchSnapshot();
}, 120_000);
