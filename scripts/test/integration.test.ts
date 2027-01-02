/**
 * End-to-end organiser workflow against isolated local D1 state directories (Miniflare via
 * `wrangler --persist-to`). Never touches .wrangler/state or any remote resource.
 */
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addMonths, expandModeChoice, monthIdOf, monthWindow, type GameRules } from '@war-machines/shared';
import { cellSquare, certificateRecord, parseCertificateRecord, parseShotRecord, rulesHash, summariseMonth } from '@war-machines/game-engine';
import { accessKeyVerifier, recoveryCodeVerifier } from '../../apps/worker/src/auth/crypto.js';
import { D1, sql } from '../lib/d1.js';
import { main as admin, replaceHooks, type VerifyReport } from '../admin.js';
import { main as backup, rowCounts } from '../backup.js';
import { main as restore } from '../restore.js';

const root = mkdtempSync(join(tmpdir(), 'wm-it-'));
const stateA = join(root, 'a');
const stateB = join(root, 'b');
const backupDir = join(root, 'backups');
const now = Math.floor(Date.now() / 1000);
const gameId = monthIdOf(now);
const start = monthWindow(gameId)!.start;
const dbA = new D1({ target: 'local', persistTo: stateA });
const dbB = new D1({ target: 'local', persistTo: stateB });
const A = ['--persist-to', stateA];

async function run(...argv: string[]) {
  return admin([...argv, ...A]);
}

let ids: { del: number; keep: number };

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await dbA.applyMigrations();
  const v1 = (await accessKeyVerifier('A'.repeat(26)))!;
  const v2 = (await accessKeyVerifier('B'.repeat(26)))!;
  await dbA.exec([
    sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (1, 'DL1ABC', 'active', ${now}, ${now})`,
    sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (2, 'DL2XYZ', 'active', ${now}, ${now})`,
    sql`INSERT INTO credentials (player_id, kind, verifier, created_at) VALUES (1, 'access_key', ${v1}, ${now})`,
    sql`INSERT INTO credentials (player_id, kind, verifier, created_at) VALUES (2, 'access_key', ${v2}, ${now})`,
    sql`INSERT INTO sessions (player_id, token_hash, created_at, expires_at, last_seen_at) VALUES (2, 'h1', ${now}, ${now + 86400}, ${now})`,
    sql`INSERT INTO sessions (player_id, token_hash, created_at, expires_at, last_seen_at) VALUES (2, 'h2', ${now}, ${now + 86400}, ${now})`,
    sql`INSERT INTO sessions (player_id, token_hash, created_at, expires_at, last_seen_at) VALUES (1, 'h3', ${now}, ${now + 86400}, ${now})`,
    sql`INSERT INTO imports (id, player_id, client_token, mode, batch_count, created_at, updated_at) VALUES ('imp1', 1, 't1', 'merge', 1, ${now}, ${now})`,
    sql`INSERT INTO import_batches (import_id, batch_index, record_count, accepted, duplicate, rejected, received_at) VALUES ('imp1', 0, 5, 5, 0, 0, ${now})`,
  ]);
  ids = { del: 1, keep: 2 };
}, 60_000);

afterAll(async () => {
  // Each D1 keeps a local database open through Wrangler's platform proxy until closed (spec 011).
  await Promise.all([dbA.close(), dbB.close()]);
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe('organiser workflow on isolated local D1', () => {
  it('prepares a game, rebuilds and verifies results, handles disputes', async () => {
    const prep = await run('game', 'prepare', gameId);
    expect(prep.exitCode).toBe(0);
    expect(prep.data).toMatchObject({ created: true, id: gameId });
    expect((await run('game', 'prepare', gameId)).data).toMatchObject({ created: false });

    const locs = ['JO62', 'JN58', 'JO31', null, 'JO62', 'IO91', 'JN47', 'JO50', 'JN69', 'JO40'];
    const qsos = locs.flatMap((loc, i) => [
      sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
          VALUES (1, ${gameId}, ${`f1-${i}`}, 'DL1ABC', 'station_callsign', ${`G${i}AA`}, ${start + 60 * (i + 1)}, '20m', 'FT8', ${loc}, 'imp1', 'imp1', ${now})`,
      sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
          VALUES (2, ${gameId}, ${`f2-${i}`}, 'DL2XYZ', 'station_callsign', ${`F${i}BB`}, ${start + 90 * (i + 1)}, '40m', 'FT8', ${locs[(i + 3) % locs.length]}, 'imp2', 'imp2', ${now})`,
    ]);
    await dbA.exec(qsos);

    expect((await run('game', 'rebuild', gameId)).data).toMatchObject({ players: 2 });
    const v = await run('game', 'verify', gameId);
    expect(v.exitCode).toBe(0);
    expect((v.data as VerifyReport).playersChecked).toBe(2);
    expect((v.data as VerifyReport).fleet).toEqual({ commitmentOk: true, layoutOk: true });

    await dbA.exec([sql`UPDATE game_results SET score = score + 1 WHERE game_id = ${gameId} AND player_id = 2`]);
    const bad = await run('game', 'verify', gameId);
    expect(bad.exitCode).toBe(1);
    expect((bad.data as VerifyReport).differences.some((d) => d.field === 'score' && d.playerId === 2)).toBe(true);
    await run('game', 'rebuild', gameId);
    expect((await run('game', 'verify', gameId)).exitCode).toBe(0);

    const d = await run('game', 'dispute', gameId, 'DL1ABC');
    expect(d.exitCode).toBe(0);
    const outcomes = (d.data as { outcomes: { kind: string }[] }).outcomes;
    // New games ignore contacts without a locator: 9 of the 10 use allowance, none is "missing_locator".
    expect(outcomes).toHaveLength(9);
    expect(outcomes.map((o) => o.kind)).not.toContain('missing_locator');
    expect(outcomes.map((o) => o.kind)).toContain('duplicate_square');
  }, 120_000);

  it('changes the counting modes of a running game (set-modes): audited, recomputed, verifiable', async () => {
    const eligible = async () =>
      (await dbA.first<{ n: number }>(sql`SELECT eligible_qsos AS n FROM game_results WHERE game_id = ${gameId} AND player_id = 1`))!.n;
    const game = async () =>
      (await dbA.first<{ rules_json: string; rules_hash: string; fleet_commitment: string }>(sql`SELECT * FROM games WHERE id = ${gameId}`))!;
    // Make the game look like one created before modes were configurable (FT8 only), add an SSB contact.
    const { modes: _m, locatorRequired: _lr, ...legacyRules } = JSON.parse((await game()).rules_json) as GameRules;
    const legacyRulesHash = await rulesHash(legacyRules as GameRules);
    await dbA.exec([
      sql`UPDATE games SET rules_json = ${JSON.stringify(legacyRules)}, rules_hash = ${legacyRulesHash} WHERE id = ${gameId}`,
      sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
          VALUES (1, ${gameId}, 'f1-ssb', 'DL1ABC', 'station_callsign', 'OK1SSB', ${start + 30}, '40m', 'SSB', 'JO70', 'imp1', 'imp1', ${now})`,
    ]);
    await run('game', 'rebuild', gameId);
    const before = await eligible();
    const commitment = (await game()).fleet_commitment;

    expect((await run('game', 'set-modes', gameId, 'all', '--confirm', 'wrong')).exitCode).toBe(3); // typed confirmation required
    const all = await run('game', 'set-modes', gameId, 'all', '--confirm', gameId);
    expect(all.exitCode).toBe(0);
    expect(all.data).toMatchObject({ changed: true, modes: 'all', deletedQsos: 0 });
    expect(await eligible()).toBe(before + 1);
    const g1 = await game();
    expect(JSON.parse(g1.rules_json).modes).toBe('all');
    expect(g1.rules_hash).not.toBe(legacyRulesHash);
    expect(g1.fleet_commitment).toBe(commitment);
    expect((await run('game', 'verify', gameId)).exitCode).toBe(0);
    expect((await run('game', 'set-modes', gameId, 'all', '--confirm', gameId)).data).toMatchObject({ changed: false });

    const ft8 = await run('game', 'set-modes', gameId, 'ft8', '--confirm', gameId);
    expect(ft8.data).toMatchObject({ changed: true, modes: ['FT8'], deletedQsos: 1 });
    expect(await eligible()).toBe(before);
    expect((await dbA.first<{ n: number }>(sql`SELECT COUNT(*) AS n FROM qsos WHERE mode = 'SSB'`))!.n).toBe(0);
    expect((await run('game', 'verify', gameId)).exitCode).toBe(0);
    const audits = await dbA.query<{ action: string }>(sql`SELECT action FROM audit_log WHERE action = 'game.set_modes'`);
    expect(audits).toHaveLength(2);

    // Contacts without a locator stop using allowance (player 1 has one): eligible drops by one.
    const req = await run('game', 'require-locator', gameId, 'yes', '--confirm', gameId);
    expect(req.data).toMatchObject({ changed: true, locatorRequired: true });
    expect(await eligible()).toBe(before - 1);
    expect(JSON.parse((await game()).rules_json).locatorRequired).toBe(true);
    expect((await run('game', 'verify', gameId)).exitCode).toBe(0);
    expect((await run('game', 'require-locator', gameId, 'yes', '--confirm', gameId)).data).toMatchObject({ changed: false });
    expect(await dbA.query(sql`SELECT action FROM audit_log WHERE action = 'game.set_locator_rule'`)).toHaveLength(1);
    expect((await run('game', 'set-modes', gameId, 'FT 8', '--confirm', gameId)).exitCode).not.toBe(0);
  }, 180_000);

  it('prepares a month on another board with its own fleet, bands and modes', async () => {
    const later = addMonths(gameId, 3);
    const prep = await run('game', 'prepare', later, '--region', 'uk-europe-v1', '--fleet', 'light-12', '--bands', '2m', '--modes', 'FT8');
    expect(prep.exitCode).toBe(0);
    const rules = JSON.parse((await dbA.first<{ rules_json: string }>(sql`SELECT rules_json FROM games WHERE id = ${later}`))!.rules_json) as GameRules;
    expect(rules.region).toMatchObject({ id: 'uk-europe-v1', west: -8, north: 59 });
    expect(rules.mask.regionId).toBe('uk-europe-v1');
    expect(rules.fleet.map((m) => m.length)).toEqual([2, 2, 2, 3, 3]);
    expect(rules).toMatchObject({ bands: ['2m'], modes: ['FT8'] });
    // Every machine sits on a land square of the new board's mask.
    const cells = (await dbA.query<{ cells_json: string }>(sql`SELECT cells_json FROM machines WHERE game_id = ${later}`)).flatMap(
      (m) => JSON.parse(m.cells_json) as number[],
    );
    for (const c of cells) expect(rules.mask.cells[c]).toBe('1');
    expect((await run('game', 'prepare', addMonths(gameId, 4), '--region', 'atlantis')).exitCode).not.toBe(0);
    expect((await run('game', 'prepare', addMonths(gameId, 4), '--fleet', 'huge')).exitCode).not.toBe(0);
  }, 180_000);

  it('upload deadline: late uploads do not count, organiser loads are exempt (ADR-0022)', async () => {
    const month = addMonths(gameId, 5);
    expect((await run('game', 'prepare', month, '--upload-within', '24')).exitCode).toBe(0);
    const g = (await dbA.first<{ rules_json: string; starts_at: number }>(sql`SELECT rules_json, starts_at FROM games WHERE id = ${month}`))!;
    expect((JSON.parse(g.rules_json) as GameRules).uploadWithinHours).toBe(24);
    const at = g.starts_at + 3600;
    // Player 1: one contact uploaded 2 days late, one loaded by an organiser (received_at NULL).
    await dbA.exec([
      sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at, received_at)
          VALUES (1, ${month}, 'dl-late', 'DL1ABC', 'station_callsign', 'OK1DL', ${at}, '20m', 'FT8', 'JO31', 'imp1', 'imp1', ${now}, ${at + 2 * 86400})`,
      sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at, received_at)
          VALUES (1, ${month}, 'dl-org', 'DL1ABC', 'station_callsign', 'OK2DL', ${at + 60}, '20m', 'FT8', 'JO40', 'imp1', 'imp1', ${now}, NULL)`,
    ]);
    expect((await run('game', 'rebuild', month)).exitCode).toBe(0);
    expect(await dbA.first(sql`SELECT consumed_qsos FROM game_results WHERE game_id = ${month} AND player_id = 1`)).toEqual({ consumed_qsos: 1 });
    expect((await run('game', 'verify', month)).exitCode).toBe(0);
    expect((await run('game', 'prepare', addMonths(gameId, 6), '--upload-within', 'soon')).exitCode).not.toBe(0);
    await dbA.exec([
      sql`DELETE FROM qsos WHERE game_id = ${month}`,
      sql`DELETE FROM game_results WHERE game_id = ${month}`,
      sql`DELETE FROM machines WHERE game_id = ${month}`,
      sql`DELETE FROM games WHERE id = ${month}`,
    ]);
  }, 180_000);

  it('prepares a shared-hits month and rebuilds/verifies it as one computation (ADR-0016)', async () => {
    const next = addMonths(gameId, 1);
    const prep = await run('game', 'prepare', next, '--hit-mode', 'shared');
    expect(prep.exitCode).toBe(0);
    const g = (await dbA.first<{ rules_json: string; starts_at: number }>(sql`SELECT rules_json, starts_at FROM games WHERE id = ${next}`))!;
    const rules = JSON.parse(g.rules_json) as GameRules;
    expect(rules.hitMode).toBe('shared');
    const tank = (await dbA.first<{ cells_json: string }>(sql`SELECT cells_json FROM machines WHERE game_id = ${next} AND type = 'tank'`))!;
    const cell = (JSON.parse(tank.cells_json) as number[])[0]!;
    const square = cellSquare(cell, rules.region);
    // Player 2 contacted the square earlier on the air than player 1.
    await dbA.exec([
      sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
          VALUES (1, ${next}, 'sh-1', 'DL1ABC', 'station_callsign', 'OK1SH', ${g.starts_at + 7200}, '20m', 'FT8', ${square}, 'imp1', 'imp1', ${now})`,
      sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
          VALUES (2, ${next}, 'sh-2', 'DL2XYZ', 'station_callsign', 'OK2SH', ${g.starts_at + 3600}, '20m', 'FT8', ${square}, 'imp1', 'imp1', ${now})`,
    ]);
    expect((await run('game', 'rebuild', next)).exitCode).toBe(0);
    const hits = await dbA.query<{ player_id: number; hits: number }>(sql`SELECT player_id, hits FROM game_results WHERE game_id = ${next} ORDER BY player_id`);
    expect(hits).toEqual([
      { player_id: 1, hits: 0 },
      { player_id: 2, hits: 1 },
    ]);
    expect((await run('game', 'verify', next)).exitCode).toBe(0);
    const d = await run('game', 'dispute', next, 'DL1ABC');
    expect((d.data as { outcomes: { kind: string }[] }).outcomes.map((o) => o.kind)).toEqual(['taken']);
    await dbA.exec([
      sql`DELETE FROM qsos WHERE game_id = ${next}`,
      sql`DELETE FROM game_results WHERE game_id = ${next}`,
      sql`DELETE FROM machines WHERE game_id = ${next}`,
      sql`DELETE FROM games WHERE id = ${next}`,
    ]);
  }, 180_000);

  it('issues a recovery code: verifier stored, sessions revoked, code never stored in plaintext', async () => {
    // Time the command itself: earlier tests can take minutes on slow CI runners.
    const before = Math.floor(Date.now() / 1000);
    const r = await run('recovery', 'issue', 'DL2XYZ');
    const after = Math.ceil(Date.now() / 1000);
    expect(r.exitCode).toBe(0);
    const code = (r.data as { recoveryCode: string }).recoveryCode;
    expect(code).toMatch(/^WM-([0-9A-Z]{4}-){6}[0-9A-Z]{2}$/);
    const cred = await dbA.first<{ verifier: string; created_by: string; expires_at: number; revoked_at: number | null }>(
      sql`SELECT verifier, created_by, expires_at, revoked_at FROM credentials WHERE player_id = ${ids.keep} AND kind = 'recovery_code'`,
    );
    expect(cred?.verifier).toBe(await recoveryCodeVerifier(code));
    expect(cred?.created_by).toBe('organiser');
    expect(cred!.expires_at).toBeGreaterThanOrEqual(before + 72 * 3600);
    expect(cred!.expires_at).toBeLessThanOrEqual(after + 72 * 3600);
    const live = await dbA.first<{ n: number }>(sql`SELECT COUNT(*) AS n FROM sessions WHERE player_id = ${ids.keep} AND revoked_at IS NULL`);
    expect(live?.n).toBe(0);
    const leaked = await dbA.first<{ n: number }>(sql`SELECT COUNT(*) AS n FROM audit_log WHERE details_json LIKE ${`%${code.slice(3, 12)}%`}`);
    expect(leaked?.n).toBe(0);
    // A second issue supersedes the first unused code.
    await run('recovery', 'issue', 'DL2XYZ');
    const codes = await dbA.query<{ revoked_at: number | null }>(
      sql`SELECT revoked_at FROM credentials WHERE player_id = ${ids.keep} AND kind = 'recovery_code' ORDER BY id`,
    );
    expect(codes.map((c) => c.revoked_at === null)).toEqual([false, true]);
  }, 60_000);

  it('enforces alias uniqueness and settings validation', async () => {
    expect((await run('alias', 'add', 'DL2XYZ', 'DL3ALT')).exitCode).toBe(0);
    expect((await run('alias', 'add', 'DL1ABC', 'DL3ALT')).exitCode).toBe(3);
    expect((await run('alias', 'add', 'DL1ABC', 'DL2XYZ')).exitCode).toBe(3);
    expect((await run('registration', 'mode', 'allowlist')).exitCode).toBe(0);
    expect((await run('settings', 'set', 'retention.qsoMonths', '500')).exitCode).toBe(2);
    const s = await dbA.first<{ value_json: string }>("SELECT value_json FROM settings WHERE key = 'registration.mode'");
    expect(s?.value_json).toBe('"allowlist"');
  }, 60_000);

  it('finalises early, refuses rebuild, deletes a player per C-14 and reports them as not replayable', async () => {
    // Spec 014: the admin tool's copy of the result upsert saves shot records too.
    expect((await run('game', 'rebuild', gameId)).exitCode).toBe(0);
    const before = await dbA.query<{ player_id: number; score: number; shots_json: string | null }>(
      sql`SELECT r.player_id, r.score, r.shots_json FROM game_results r JOIN players p ON p.id = r.player_id
           WHERE r.game_id = ${gameId} AND r.eligible_qsos > 0 AND p.status = 'active'`,
    );
    expect(before.length).toBeGreaterThan(0);
    for (const r of before) expect(parseShotRecord(r.shots_json)).not.toBeNull();
    const rules = JSON.parse((await dbA.first<{ rules_json: string }>(sql`SELECT rules_json FROM games WHERE id = ${gameId}`))!.rules_json) as GameRules;
    const fleetRows = await dbA.query<{ ordinal: number; type: string; name: string; length: number; cells_json: string }>(
      sql`SELECT ordinal, type, name, length, cells_json FROM machines WHERE game_id = ${gameId} ORDER BY ordinal`,
    );
    const expected = summariseMonth(
      before.map((r) => ({ playerId: r.player_id, score: r.score, shots: parseShotRecord(r.shots_json) })),
      fleetRows.map((m) => ({ ordinal: m.ordinal, type: m.type, name: m.name, length: m.length, cells: JSON.parse(m.cells_json) as number[] })),
      rules,
      rules.revealFleetOnCompletion,
    );

    expect((await run('game', 'finalise', gameId)).exitCode).toBe(3); // window still open
    expect((await run('game', 'finalise', gameId, '--allow-early', '--confirm', 'wrong')).exitCode).toBe(3);
    const fin = await run('game', 'finalise', gameId, '--allow-early', '--confirm', gameId);
    expect(fin.exitCode).toBe(0);
    // The same summary the Worker's finalise step builds, and no shot records left behind (ADR-0023).
    const summary = await dbA.first<{ summary_json: string }>(sql`SELECT summary_json FROM game_summaries WHERE game_id = ${gameId}`);
    expect(JSON.parse(summary!.summary_json)).toEqual(expected);
    const kept = await dbA.first<{ n: number }>(sql`SELECT COUNT(*) AS n FROM game_results WHERE game_id = ${gameId} AND shots_json IS NOT NULL`);
    expect(kept?.n).toBe(0);
    // Spec 016: the same certificate records the Worker's finalise step stores, one per ranked player.
    const fleet = fleetRows.map((m) => ({ ordinal: m.ordinal, type: m.type, name: m.name, length: m.length, cells: JSON.parse(m.cells_json) as number[] }));
    const certs = await dbA.query<{ player_id: number; certificate_json: string | null }>(
      sql`SELECT player_id, certificate_json FROM game_results WHERE game_id = ${gameId} AND final_rank IS NOT NULL`,
    );
    expect(certs.length).toBe(before.length);
    for (const c of certs) {
      const shots = parseShotRecord(before.find((b) => b.player_id === c.player_id)!.shots_json)!;
      expect(parseCertificateRecord(c.certificate_json)).toEqual(certificateRecord(shots, fleet));
    }
    expect((await run('game', 'rebuild', gameId)).exitCode).toBe(3);

    expect((await run('player', 'delete', 'DL1ABC', '--yes')).exitCode).toBe(3); // no typed confirmation
    const del = await run('player', 'delete', 'DL1ABC', '--yes', '--confirm', 'DL1ABC');
    expect(del.exitCode).toBe(0);
    const p = await dbA.first<{ callsign: string; status: string; display_name: string | null }>(
      sql`SELECT callsign, status, display_name FROM players WHERE id = ${ids.del}`,
    );
    expect(p).toEqual({ callsign: `DELETED-${ids.del}`, status: 'deleted', display_name: null });
    const left = await dbA.first<Record<string, number>>(
      sql`SELECT (SELECT COUNT(*) FROM qsos WHERE player_id = ${ids.del}) AS qsos, (SELECT COUNT(*) FROM credentials WHERE player_id = ${ids.del}) AS creds,
                 (SELECT COUNT(*) FROM sessions WHERE player_id = ${ids.del}) AS sessions, (SELECT COUNT(*) FROM imports WHERE player_id = ${ids.del}) AS imports,
                 (SELECT COUNT(*) FROM import_batches) AS batches, (SELECT COUNT(*) FROM game_results WHERE player_id = ${ids.del} AND final_rank IS NOT NULL) AS standings`,
    );
    expect(left).toEqual({ qsos: 0, creds: 0, sessions: 0, imports: 0, batches: 0, standings: 1 });
    // Spec 016: the deleted player's certificates go with the account.
    const certLeft = await dbA.first<{ n: number }>(sql`SELECT COUNT(*) AS n FROM game_results WHERE player_id = ${ids.del} AND certificate_json IS NOT NULL`);
    expect(certLeft?.n).toBe(0);
    const audit = await dbA.first<{ subject: string; details_json: string }>("SELECT subject, details_json FROM audit_log WHERE action = 'player.deleted'");
    expect(audit?.subject).toBe(`player:${ids.del}`);
    expect(audit?.details_json).not.toContain('DL1ABC');

    // ADR-0013: the deleted player's purged QSOs are "not replayable", not a mismatch.
    const v = await run('game', 'verify', gameId);
    expect(v.exitCode).toBe(0);
    const rep = v.data as VerifyReport;
    expect(rep.notReplayable).toEqual([{ player: `DELETED-${ids.del}`, playerId: ids.del, reason: 'deleted' }]);
    expect(rep.playersChecked).toBe(1);
  }, 120_000);

  it('retention apply deletes audit entries older than 180 days, except rule changes', async () => {
    const old = now - 181 * 86_400;
    await dbA.exec([
      sql`INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (${old}, 'player:1', 'player.register', 'M0OLD', '{}')`,
      sql`INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (${old}, 'organiser', 'game.set_modes', '2020-01', '{}')`,
    ]);
    const r = await run('retention', 'apply', '--yes');
    expect(r.exitCode).toBe(0);
    expect(r.data).toMatchObject({ auditEntriesDeleted: 1 });
    expect(await dbA.query(sql`SELECT action FROM audit_log WHERE at < ${now - 180 * 86_400}`)).toEqual([{ action: 'game.set_modes' }]);
    expect(await dbA.query(sql`SELECT action FROM audit_log WHERE action = 'player.deleted'`)).toHaveLength(1); // recent entries stay
  }, 60_000);

  it('backs up (encrypted) and restores into a fresh database with identical data', async () => {
    process.env.WM_BACKUP_PASSPHRASE = 'integration-test-passphrase';
    try {
      // Spec 020: the organiser role is part of a backup.
      await dbA.exec([sql`INSERT INTO organisers (player_id, granted_at, granted_by) VALUES (${ids.keep}, ${now}, 'organiser')`]);
      expect(await backup([...A, '--out', backupDir, '--encrypt'])).toBe(0);
      const files = readdirSync(backupDir);
      const wmbak = files.find((f) => f.endsWith('.wmbak'));
      expect(wmbak).toBeDefined();
      expect(files.some((f) => f.endsWith('.sql'))).toBe(false); // plaintext removed
      expect(files.some((f) => f.endsWith('.manifest.json'))).toBe(true);

      expect(await restore(['--file', join(backupDir, wmbak!), '--persist-to', stateB])).toBe(0);
      const [ca, cb] = [await rowCounts(dbA), await rowCounts(dbB)];
      expect({ ...cb, audit_log: cb.audit_log! - 1 }).toEqual(ca); // restore adds one audit row
      const verifiers = async (db: D1) => db.query('SELECT id, player_id, kind, verifier, revoked_at FROM credentials ORDER BY id');
      expect(await verifiers(dbB)).toEqual(await verifiers(dbA));
      const games = async (db: D1) => db.query('SELECT * FROM games ORDER BY id');
      expect(await games(dbB)).toEqual(await games(dbA));
      expect(await dbB.query('SELECT * FROM organisers')).toEqual([{ player_id: ids.keep, granted_at: now, granted_by: 'organiser' }]);

      // A populated target is refused without --force-overwrite.
      expect(await restore(['--file', join(backupDir, wmbak!), '--persist-to', stateB])).toBe(3);
      // Wrong passphrase fails cleanly.
      process.env.WM_BACKUP_PASSPHRASE = 'not-the-right-passphrase';
      expect(await restore(['--file', join(backupDir, wmbak!), '--persist-to', join(root, 'c')])).toBe(3);
    } finally {
      delete process.env.WM_BACKUP_PASSPHRASE;
    }
  }, 300_000); // slow on GitHub windows-latest runners (timed out at 120 s in CI run 46016858659)
});

describe("game load: organiser uploads a club log export on members' behalf", () => {
  const stateD = join(root, 'd');
  const dbD = new D1({ target: 'local', persistTo: stateD });
  const runD = (...argv: string[]) => admin([...argv, '--persist-to', stateD]);
  // Contact times in the current month, a few seconds apart and never in the future.
  const at = (n: number) => new Date((start + n) * 1000).toISOString().slice(0, 19) + 'Z';
  const csvFile = join(root, 'club.csv');
  afterAll(() => dbD.close());

  beforeAll(async () => {
    await dbD.applyMigrations();
    await dbD.exec([sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (1, 'G4AAA', 'active', ${now}, ${now})`]);
    expect((await runD('game', 'prepare', gameId)).exitCode).toBe(0);
    const prev = monthWindow(addMonths(gameId, -1))!.start;
    const rows = [
      'PartitionKey,RowKey,Callsign,QsoDate,Mode,SubMode,BandTx,Frequency,GridSquare',
      `G4AAA,1,DL1ABC,${at(1)},FT8,,20m,14.074,JO62`,
      `G4AAA,2,F5XYZ,${at(2)},MFSK,FT4,40m,7.047,JN18`,
      `G4AAA,3,OK1ZZ,${at(3)},FT8,,20m,14.074,`, // no locator: stored, uses no allowance
      `G4AAA,4,OLD1,${new Date((prev + 60) * 1000).toISOString()},FT8,,20m,14.074,JO31`, // previous month: ignored
      `M0NEW,5,DL2BBB,${at(4)},FT8,,20m,14.074,JO31`,
      `MONEW,6,DL3CCC,${at(5)},FT8,,20m,14.074,JN58`, // mistyped operator, merged into M0NEW
      `MONEW,7,DL2BBB,${at(4)},FT8,,20m,14.074,JO31`, // same contact again: stored once
      `M0NEW,8,BAD CALL,${at(6)},FT8,,20m,14.074,JO31`,
    ];
    writeFileSync(csvFile, rows.join('\n') + '\n');
  }, 60_000);

  it('dry-runs, loads (creating missing players), dedupes a re-load and verifies', async () => {
    const merge = ['--merge', 'MONEW=M0NEW'];
    const dry = await runD('game', 'load', gameId, csvFile, ...merge, '--dry-run');
    expect(dry.exitCode).toBe(0);
    expect(dry.data).toMatchObject({
      dryRun: true,
      newPlayers: ['M0NEW'],
      operators: [
        { callsign: 'G4AAA', status: 'existing', contacts: 3, accepted: 3, duplicate: 0 },
        { callsign: 'M0NEW', status: 'new', contacts: 4, accepted: 2, rejected: { INVALID_CALLSIGN: 1 } },
      ],
    });
    expect((await dbD.first<{ n: number }>('SELECT COUNT(*) AS n FROM qsos'))!.n).toBe(0);
    expect((await dbD.first<{ n: number }>("SELECT COUNT(*) AS n FROM players WHERE callsign = 'M0NEW'"))!.n).toBe(0);

    expect((await runD('game', 'load', gameId, csvFile, ...merge, '--confirm', 'wrong')).exitCode).toBe(3);
    const load = await runD('game', 'load', gameId, csvFile, ...merge, '--confirm', gameId);
    expect(load.error).toBeUndefined();
    expect(load.exitCode).toBe(0);
    expect(load.data).toMatchObject({ players: 2 });
    expect(
      await dbD.query('SELECT p.callsign, COUNT(*) AS n FROM qsos q JOIN players p ON p.id = q.player_id GROUP BY p.callsign ORDER BY p.callsign'),
    ).toEqual([
      { callsign: 'G4AAA', n: 3 },
      { callsign: 'M0NEW', n: 2 },
    ]);
    // The new player has no credential; the load is audited and listed as an upload.
    expect((await dbD.first<{ n: number }>("SELECT COUNT(*) AS n FROM credentials c JOIN players p ON p.id = c.player_id WHERE p.callsign = 'M0NEW'"))!.n).toBe(
      0,
    );
    expect(await dbD.query("SELECT action FROM audit_log WHERE action IN ('game.load', 'game.rebuild') ORDER BY id")).toEqual([
      { action: 'game.load' },
      { action: 'game.rebuild' },
    ]);
    expect((await dbD.first<{ source: string }>('SELECT source FROM imports LIMIT 1'))!.source).toBe('organiser load: club.csv');
    const g4 = await dbD.first<{ eligible_qsos: number }>(
      "SELECT r.eligible_qsos FROM game_results r JOIN players p ON p.id = r.player_id WHERE p.callsign = 'G4AAA'",
    );
    expect(g4!.eligible_qsos).toBe(2); // the contact without a locator uses no allowance
    expect((await runD('game', 'verify', gameId)).exitCode).toBe(0);

    // Loading the same file again changes nothing: every contact is a duplicate.
    const again = await runD('game', 'load', gameId, csvFile, ...merge, '--confirm', gameId);
    expect(again.data).toMatchObject({ newPlayers: [], operators: [{ duplicate: 3 }, { duplicate: 2, status: 'existing' }] });
    expect((await dbD.first<{ n: number }>('SELECT COUNT(*) AS n FROM qsos'))!.n).toBe(5);
    expect((await runD('game', 'verify', gameId)).exitCode).toBe(0);
  }, 180_000);

  it('refuses a missing file argument or file', async () => {
    expect((await runD('game', 'load', gameId)).exitCode).toBe(2);
    expect((await runD('game', 'load', gameId, join(root, 'missing.csv'))).exitCode).toBe(3);
  });
});

// Worked All 018 (FR-011, FR-012; SC-004): a database holding another product's data is refused
// before any migration, and nothing changes in it.
describe('qso: organiser corrections, since members can only add contacts (ADR-0024)', () => {
  const stateE = join(root, 'e');
  const dbE = new D1({ target: 'local', persistTo: stateE });
  const runE = (...argv: string[]) => admin([...argv, '--persist-to', stateE]);
  const stored = async (playerId: number) => (await dbE.first<{ n: number }>(sql`SELECT COUNT(*) AS n FROM qsos WHERE player_id = ${playerId}`))!.n;
  const eligible = async (playerId: number) =>
    (await dbE.first<{ n: number }>(sql`SELECT eligible_qsos AS n FROM game_results WHERE game_id = ${gameId} AND player_id = ${playerId}`))!.n;
  afterAll(() => dbE.close());

  beforeAll(async () => {
    await dbE.applyMigrations();
    await dbE.exec([
      sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (1, 'G4AAA', 'active', ${now}, ${now})`,
      sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (2, 'G4BBB', 'active', ${now}, ${now})`,
    ]);
    expect((await runE('game', 'prepare', gameId)).exitCode).toBe(0);
    const contact = (playerId: number, n: number, loc: string) =>
      sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
          VALUES (${playerId}, ${gameId}, ${`e${playerId}-${n}`}, ${playerId === 1 ? 'G4AAA' : 'G4BBB'}, 'station_callsign', ${`DL${n}QQ`}, ${start + 60 * n}, '20m', 'FT8', ${loc}, 'imp', 'imp', ${now})`;
    await dbE.exec([contact(1, 1, 'JO62'), contact(1, 2, 'JN58'), contact(1, 3, 'JO31'), contact(2, 4, 'JO40')]);
    expect((await runE('game', 'rebuild', gameId)).exitCode).toBe(0);
  }, 60_000);

  it('lists, removes chosen contacts or a whole month, recomputes and audits; never touches a completed month', async () => {
    const list = await runE('qso', 'list', 'G4AAA', gameId);
    expect(list.exitCode).toBe(0);
    const qsoIds = (list.data as { qsos: { id: number }[] }).qsos.map((q) => q.id);
    expect(qsoIds).toHaveLength(3);

    expect((await runE('qso', 'remove', 'G4AAA', gameId, '--ids', String(qsoIds[0]), '--confirm', 'wrong')).exitCode).toBe(3);
    expect((await runE('qso', 'remove', 'G4AAA', gameId, '--ids', '999999', '--confirm', 'G4AAA')).exitCode).toBe(3);
    expect((await runE('qso', 'remove', 'G4AAA', gameId, '--ids', 'all', '--confirm', 'G4AAA')).exitCode).toBe(2);
    expect(await stored(1)).toBe(3);

    const one = await runE('qso', 'remove', 'G4AAA', gameId, '--ids', String(qsoIds[0]), '--confirm', 'G4AAA', '--note', 'wrong locator');
    expect(one.exitCode).toBe(0);
    expect(one.data).toMatchObject({ removed: 1, ids: [qsoIds[0]] });
    expect(await stored(1)).toBe(2);
    expect(await eligible(1)).toBe(2);
    expect((await runE('game', 'verify', gameId)).exitCode).toBe(0);

    const all = await runE('qso', 'remove', 'G4AAA', gameId, '--confirm', 'G4AAA');
    expect(all.data).toMatchObject({ removed: 2 });
    expect(await stored(1)).toBe(0);
    expect(await eligible(1)).toBe(0);
    expect(await stored(2)).toBe(1); // other players untouched
    expect((await runE('qso', 'remove', 'G4AAA', gameId, '--confirm', 'G4AAA')).data).toMatchObject({ removed: 0 });

    const audits = await dbE.query<{ subject: string; details_json: string }>(
      sql`SELECT subject, details_json FROM audit_log WHERE action = 'qso.removed' ORDER BY id`,
    );
    expect(audits.map((a) => a.subject)).toEqual([gameId, gameId]);
    expect(JSON.parse(audits[0]!.details_json)).toMatchObject({ callsign: 'G4AAA', removed: 1, ids: [qsoIds[0]], note: 'wrong locator' });
    expect(JSON.parse(audits[1]!.details_json)).toMatchObject({ removed: 2, ids: 'all' });

    expect((await runE('game', 'finalise', gameId, '--allow-early', '--confirm', gameId)).exitCode).toBe(0);
    expect((await runE('qso', 'remove', 'G4BBB', gameId, '--confirm', 'G4BBB')).exitCode).toBe(3);
    expect(await stored(2)).toBe(1);
  }, 120_000);
});

// Spec 015, ADR-0025: replace the running game with a fresh one for the rest of the month.
describe('game replace: end the running game and start another part-way through the month', () => {
  const stateR = join(root, 'r');
  const dbR = new D1({ target: 'local', persistTo: stateR });
  const runR = (...argv: string[]) => admin([...argv, '--persist-to', stateR]);
  const second = `${gameId}b`;
  const game = (id: string) => dbR.first<Record<string, unknown> & { rules_json: string }>(sql`SELECT * FROM games WHERE id = ${id}`);
  afterAll(() => dbR.close());

  beforeAll(async () => {
    await dbR.applyMigrations();
    await dbR.exec([
      sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (1, 'G4AAA', 'active', ${now}, ${now})`,
      sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (2, 'G4BBB', 'active', ${now}, ${now})`,
    ]);
    expect((await runR('game', 'prepare', gameId)).exitCode).toBe(0);
    const contact = (playerId: number, n: number, loc: string) =>
      sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
          VALUES (${playerId}, ${gameId}, ${`r${playerId}-${n}`}, ${playerId === 1 ? 'G4AAA' : 'G4BBB'}, 'station_callsign', ${`DL${n}QQ`}, ${start + 60 * n}, '20m', 'FT8', ${loc}, 'imp', 'imp', ${now})`;
    await dbR.exec([contact(1, 1, 'JO62'), contact(1, 2, 'JN58'), contact(2, 3, 'JO40')]);
    expect((await runR('game', 'rebuild', gameId)).exitCode).toBe(0);
  }, 120_000);

  it('validates before changing anything', async () => {
    expect((await runR('game', 'replace', gameId, '--hit-mode', 'shared', '--armour', '2', '--dry-run')).exitCode).toBe(2);
    expect((await runR('game', 'replace', '2026-12j')).exitCode).toBe(2);
    expect((await runR('game', 'replace', `${gameId}d`)).exitCode).toBe(3); // GAME_NOT_FOUND
    const dry = await runR('game', 'replace', gameId, '--armour', '2', '--dry-run');
    expect(dry.exitCode).toBe(0);
    expect(dry.data).toMatchObject({ dryRun: true, replaced: { id: gameId }, replacement: { id: second } });
    expect((await runR('game', 'replace', gameId, '--armour', '2', '--confirm', 'wrong')).exitCode).toBe(3);
    expect(await game(second)).toBeNull();
    expect((await game(gameId))!.finalised_at).toBeNull();
  }, 120_000);

  it('changes nothing when contacts arrive while it prepares (GAME_CHANGED)', async () => {
    replaceHooks.beforeWrite = () =>
      dbR.exec([
        sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
            VALUES (2, ${gameId}, 'r-late', 'G4BBB', 'station_callsign', 'OK9LATE', ${start + 600}, '20m', 'FT8', 'JN69', 'imp', 'imp', ${now})`,
      ]);
    try {
      const res = await runR('game', 'replace', gameId, '--armour', '2', '--confirm', gameId);
      expect(res.exitCode).toBe(1);
      expect(res.error?.code).toBe('GAME_CHANGED');
    } finally {
      replaceHooks.beforeWrite = undefined;
    }
    expect(await game(second)).toBeNull();
    expect((await game(gameId))!.finalised_at).toBeNull();
    expect((await runR('game', 'rebuild', gameId)).exitCode).toBe(0);
  }, 120_000);

  it('ends and finalises the old game and creates the replacement in one step', async () => {
    const before = (await game(gameId))!;
    const res = await runR('game', 'replace', gameId, '--armour', '2', '--note', 'too easy', '--confirm', gameId);
    expect(res.exitCode).toBe(0);
    const data = res.data as {
      replaced: { id: string; players: number };
      replacement: { id: string; name: string; rulesHash: string; fleetCommitment: string };
    };
    expect(data.replaced).toMatchObject({ id: gameId, players: 2 });
    expect(data.replacement.id).toBe(second);
    expect(data.replacement.name).toMatch(/ \(game 2\)$/);

    const old = (await game(gameId))!;
    const at = old.finalised_at as number;
    expect(old.ends_at).toBe(at);
    expect(old.submission_closes_at).toBe(at);
    expect(old.rules_json).toBe(before.rules_json);
    expect(old.fleet_commitment).toBe(before.fleet_commitment);
    const ranks = await dbR.query<{ player_id: number; final_rank: number | null; shots_json: string | null }>(
      sql`SELECT player_id, final_rank, shots_json FROM game_results WHERE game_id = ${gameId} ORDER BY player_id`,
    );
    expect(ranks.every((r) => r.final_rank !== null && r.shots_json === null)).toBe(true);
    expect(await dbR.first(sql`SELECT game_id FROM game_summaries WHERE game_id = ${gameId}`)).not.toBeNull();

    const neu = (await game(second))!;
    const oldRules = JSON.parse(before.rules_json) as GameRules;
    const rules = JSON.parse(neu.rules_json) as GameRules;
    expect(rules.armour).toBe(2);
    expect(rules.region).toEqual(oldRules.region);
    expect(rules.fleet).toEqual(oldRules.fleet);
    expect(rules.hitMode).toBe(oldRules.hitMode);
    expect(neu.starts_at).toBe(at);
    expect(neu.ends_at).toBe(monthWindow(gameId)!.end);
    expect(neu.submission_closes_at).toBe(monthWindow(gameId)!.end + rules.submissionGraceDays * 86400);
    expect(neu.replaces_game_id).toBe(gameId);
    expect(neu.created_by).toBe('organiser');
    expect(neu.fleet_commitment).toBe(data.replacement.fleetCommitment);
    expect(neu.fleet_commitment).not.toBe(before.fleet_commitment);

    const actions = await dbR.query<{ action: string; subject: string; details_json: string }>(
      sql`SELECT action, subject, details_json FROM audit_log WHERE action IN ('game.replace', 'game.finalise', 'game.create') AND at = ${at} ORDER BY id`,
    );
    expect(actions.map((a) => [a.action, a.subject])).toEqual([
      ['game.finalise', gameId],
      ['game.create', second],
      ['game.replace', gameId],
    ]);
    expect(JSON.parse(actions[0]!.details_json)).toMatchObject({ early: true, replaced: true });
    expect(JSON.parse(actions[1]!.details_json)).toMatchObject({ replaces: gameId });
    expect(JSON.parse(actions[2]!.details_json)).toMatchObject({ replacement: second, note: 'too easy', rulesHash: data.replacement.rulesHash });

    const v = await runR('game', 'verify', '--all');
    expect(v.exitCode).toBe(0);
    expect((await runR('game', 'list')).exitCode).toBe(0);
    expect((await runR('game', 'inspect', second)).exitCode).toBe(0);
  }, 120_000);

  it('refuses a game that is no longer active, and can replace a replacement', async () => {
    const again = await runR('game', 'replace', gameId, '--confirm', gameId);
    expect(again.exitCode).toBe(3);
    expect(again.error?.code).toBe('GAME_NOT_ACTIVE');
    const third = await runR('game', 'replace', second, '--confirm', second);
    expect(third.exitCode).toBe(0);
    expect((third.data as { replacement: { id: string } }).replacement.id).toBe(`${gameId}c`);
    expect(JSON.parse((await game(`${gameId}c`))!.rules_json).armour).toBe(2); // inherited from game 2
  }, 120_000);
});

describe("another product's database", () => {
  const stateW = join(root, 'other-product');
  const other = new D1({ target: 'local', persistTo: stateW });
  afterAll(() => other.close());

  it('applyMigrations refuses it and changes nothing', async () => {
    await other.exec([
      'CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)',
      "INSERT INTO d1_migrations (name) VALUES ('0001_refdata.sql')",
      'CREATE TABLE synthetic (id INTEGER PRIMARY KEY)',
      'INSERT INTO synthetic (id) VALUES (1), (2)',
    ]);
    await expect(other.applyMigrations()).rejects.toThrow(
      /holds another product's data \(its first migration is 0001_refdata\.sql; this product's first migration is 0001_initial\.sql\)/,
    );
    const tables = await other.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
    expect(tables.map((t) => t.name).filter((n) => n !== 'sqlite_sequence' && !n.startsWith('_cf_'))).toEqual(['d1_migrations', 'synthetic']);
    expect(await other.query('SELECT name FROM d1_migrations')).toEqual([{ name: '0001_refdata.sql' }]);
  });

  it("War Machines' own database passes (dbA is migrated)", async () => {
    expect(await dbA.ownerProblem()).toBeNull();
  });
});

describe('player handicap: a fog or thick fog handicap for one player (spec 018)', () => {
  beforeAll(async () => {
    await dbA.exec([
      sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (30, 'G4HCP', 'active', ${now}, ${now})`,
      sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (31, 'G4GON', 'deleted', ${now}, ${now})`,
    ]);
  }, 60_000);

  const stored = async () =>
    (await dbA.first<{ fog_handicap: string | null; fog_handicap_set_at: number | null }>(
      sql`SELECT fog_handicap, fog_handicap_set_at FROM players WHERE id = 30`,
    ))!;
  const audits = async () =>
    (await dbA.query<{ action: string; details_json: string }>(sql`SELECT action, details_json FROM audit_log WHERE subject = 'G4HCP' ORDER BY id`)).map(
      (a) => ({ action: a.action, details: JSON.parse(a.details_json) as Record<string, unknown> }),
    );

  it('sets, changes and removes a handicap, audited; repeating a value changes nothing', async () => {
    const set = await run('player', 'handicap', 'G4HCP', 'thick', '--note', 'won Nov and Dec');
    expect(set.exitCode).toBe(0);
    expect(set.data).toMatchObject({ changed: true, from: null, to: 'thick' });
    const s1 = await stored();
    expect(s1.fog_handicap).toBe('thick');
    expect(s1.fog_handicap_set_at).toBeGreaterThanOrEqual(now);

    expect((await run('player', 'handicap', 'G4HCP', 'fog')).data).toMatchObject({ changed: true, from: 'thick', to: 'fog' });
    expect((await run('player', 'handicap', 'G4HCP', 'fog')).data).toMatchObject({ changed: false, from: 'fog', to: 'fog' });
    expect((await stored()).fog_handicap).toBe('fog');

    expect((await run('player', 'handicap', 'G4HCP', 'none')).data).toMatchObject({ changed: true, from: 'fog', to: null });
    expect(await stored()).toEqual({ fog_handicap: null, fog_handicap_set_at: null });

    expect(await audits()).toEqual([
      { action: 'player.handicap_set', details: { playerId: 30, from: null, to: 'thick', note: 'won Nov and Dec' } },
      { action: 'player.handicap_set', details: { playerId: 30, from: 'thick', to: 'fog' } },
      { action: 'player.handicap_removed', details: { playerId: 30, from: 'fog' } },
    ]);
  }, 120_000);

  it('refuses an unknown or deleted callsign and any other strength', async () => {
    const unknown = await run('player', 'handicap', 'G4NOP', 'thick');
    expect(unknown.exitCode).toBe(3);
    expect(unknown.error?.code).toBe('PLAYER_NOT_FOUND');
    const gone = await run('player', 'handicap', 'G4GON', 'thick');
    expect(gone.exitCode).toBe(3);
    expect(gone.error?.code).toBe('PLAYER_DELETED');
    const bad = await run('player', 'handicap', 'G4HCP', 'light');
    expect(bad.exitCode).toBe(2);
    expect(bad.error?.message).toContain('A handicap is "fog", "thick" or "none", e.g. player handicap G4HCP thick.');
    expect((await run('player', 'handicap', 'G4HCP')).exitCode).toBe(2);
    expect((await stored()).fog_handicap).toBeNull();
  }, 120_000);

  const printed = () =>
    vi
      .mocked(console.log)
      .mock.calls.map((c) => String(c[0]))
      .join('\n');

  it('list --handicapped, show, suspend keeps it, delete clears it', async () => {
    await dbA.exec([
      sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (32, 'G4HCQ', 'active', ${now}, ${now})`,
      sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (33, 'G4HCR', 'active', ${now}, ${now})`,
    ]);
    expect((await run('player', 'handicap', 'G4HCP', 'thick')).exitCode).toBe(0);
    expect((await run('player', 'handicap', 'G4HCQ', 'fog')).exitCode).toBe(0);

    const list = await run('player', 'list', '--handicapped');
    expect(list.exitCode).toBe(0);
    const rows = list.data as { callsign: string; fog_handicap: string; fog_handicap_set_at: number }[];
    expect(rows.map((r) => [r.callsign, r.fog_handicap])).toEqual([
      ['G4HCP', 'thick'],
      ['G4HCQ', 'fog'],
    ]);
    expect(printed()).toMatch(/G4HCP.*thick.*\d{4}-\d\d-\d\dT\d\d:\d\d/);

    vi.mocked(console.log).mockClear();
    const show = await run('player', 'show', 'G4HCP');
    expect(show.data).toMatchObject({ fogHandicap: 'thick', fogHandicapSetAt: expect.stringMatching(/Z$/) });
    expect(printed()).toMatch(/Handicap: thick fog \(since \d{4}-\d\d-\d\dT[\d:]+Z?\)/);
    vi.mocked(console.log).mockClear();
    expect((await run('player', 'show', 'G4HCR')).data).toMatchObject({ fogHandicap: null, fogHandicapSetAt: null });
    expect(printed()).toContain('Handicap: none');

    // Suspending keeps the handicap; the list combines with --status.
    expect((await run('player', 'suspend', 'G4HCQ')).exitCode).toBe(0);
    expect(((await run('player', 'list', '--handicapped', '--status', 'suspended')).data as { callsign: string }[]).map((r) => r.callsign)).toEqual(['G4HCQ']);

    // Deleting clears it.
    expect((await run('player', 'delete', 'G4HCP', '--yes', '--confirm', 'G4HCP')).exitCode).toBe(0);
    expect(await stored()).toEqual({ fog_handicap: null, fog_handicap_set_at: null });
    expect(((await run('player', 'list', '--handicapped')).data as { callsign: string }[]).map((r) => r.callsign)).toEqual(['G4HCQ']);
  }, 120_000);
});

describe('organiser role: who can use the organiser area (spec 020)', () => {
  const state = join(root, 'organisers');
  const db = new D1({ target: 'local', persistTo: state });
  const cmd = (...argv: string[]) => admin([...argv, '--persist-to', state]);
  const code = async (...argv: string[]) => {
    const r = await cmd(...argv);
    return r.error ? `${r.exitCode} ${r.error.code}` : r.exitCode;
  };
  const printed = async (...argv: string[]) => {
    vi.mocked(console.log).mockClear();
    vi.mocked(console.error).mockClear();
    await cmd(...argv);
    return [...vi.mocked(console.log).mock.calls, ...vi.mocked(console.error).mock.calls].flat().join('\n');
  };
  const entries = () => db.query(sql`SELECT actor, action, subject, details_json FROM audit_log WHERE action LIKE 'organiser.%' ORDER BY id`);

  beforeAll(async () => {
    await db.applyMigrations();
    await db.exec([
      sql`INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES
          (1, 'M0AAA', 'active', ${now}, ${now}), (2, 'M0BBB', 'active', ${now}, ${now}), (3, 'M0LDD', 'active', ${now}, ${now}), (4, 'M0SUS', 'suspended', ${now}, ${now})`,
      ...[1, 2, 4].map((id) => sql`INSERT INTO credentials (player_id, kind, verifier, created_at) VALUES (${id}, 'access_key', ${`v${id}`}, ${now})`),
    ]);
  }, 60_000);
  afterAll(() => db.close());

  it('refuses whoever cannot be one, and lists nobody at first', async () => {
    expect((await cmd('organiser', 'list')).data).toEqual([]);
    expect(await code('organiser', 'add', 'M0NOB')).toBe('3 PLAYER_NOT_FOUND');
    expect(await code('organiser', 'add', 'M0SUS')).toBe('3 PLAYER_SUSPENDED');
    expect(await code('organiser', 'add', 'M0LDD')).toBe('3 PLAYER_HAS_NO_KEY');
    await db.exec([sql`UPDATE credentials SET revoked_at = ${now} WHERE player_id = 2`]);
    expect(await code('organiser', 'add', 'M0BBB')).toBe('3 PLAYER_HAS_NO_KEY');
    await db.exec([sql`UPDATE credentials SET revoked_at = NULL WHERE player_id = 2`]);
    expect(await code('organiser', 'remove', 'M0AAA')).toBe('3 NOT_ORGANISER');
    expect(await code('organiser', 'frob')).toBe('2 INVALID_ARGUMENT');
    expect(await entries()).toEqual([]);
  }, 60_000);

  it('makes the first one, shows the role, and removes others freely', async () => {
    expect((await cmd('organiser', 'add', 'm0aaa', '--note', 'chair')).data).toEqual({ changed: true });
    expect(await code('organiser', 'add', 'M0AAA')).toBe('3 ALREADY_ORGANISER');
    expect(await code('organiser', 'add', 'M0BBB')).toBe(0);
    expect((await cmd('organiser', 'list')).data).toMatchObject([
      { callsign: 'M0AAA', status: 'active', grantedBy: 'Command line' },
      { callsign: 'M0BBB', status: 'active', grantedBy: 'Command line' },
    ]);
    expect(await printed('player', 'show', 'M0AAA')).toMatch(/Organiser: yes \(since 20/);
    expect(await printed('player', 'show', 'M0LDD')).toContain('Organiser: no');
    expect(((await cmd('player', 'list', '--organisers')).data as { callsign: string }[]).map((p) => p.callsign)).toEqual(['M0AAA', 'M0BBB']);
    expect((await cmd('organiser', 'remove', 'M0BBB')).data).toEqual({ changed: true });
    expect(await entries()).toEqual([
      { actor: 'organiser', action: 'organiser.granted', subject: 'M0AAA', details_json: '{"playerId":1,"note":"chair"}' },
      { actor: 'organiser', action: 'organiser.granted', subject: 'M0BBB', details_json: '{"playerId":2}' },
      { actor: 'organiser', action: 'organiser.removed', subject: 'M0BBB', details_json: '{"playerId":2}' },
    ]);
  }, 60_000);

  it('asks for the callsign before removing the last active one', async () => {
    expect(await code('organiser', 'remove', 'M0AAA', '--confirm', 'M0BBB')).toBe('3 CONFIRMATION_REQUIRED');
    expect((await cmd('organiser', 'list')).data).toHaveLength(1);
    expect(await code('organiser', 'remove', 'M0AAA', '--confirm', 'M0AAA')).toBe(0);
    expect((await cmd('organiser', 'list')).data).toEqual([]);
  }, 60_000);

  it('warns when an organiser is suspended or deleted, and deleting takes the role', async () => {
    await cmd('organiser', 'add', 'M0AAA');
    await cmd('organiser', 'add', 'M0BBB');
    const first = await printed('player', 'suspend', 'M0AAA');
    expect(first).toContain('NOTE: M0AAA is an organiser. ');
    expect(await printed('player', 'suspend', 'M0BBB')).toContain('the last active one');
    expect(await printed('player', 'suspend', 'M0LDD')).not.toContain('organiser.');
    await cmd('player', 'unsuspend', 'M0AAA');
    expect(await printed('player', 'delete', 'M0AAA', '--confirm', 'M0AAA')).toContain('Deleting them removes the role too.');
    expect((await cmd('organiser', 'list')).data).toMatchObject([{ callsign: 'M0BBB', status: 'suspended' }]);
  }, 60_000);

  it('the help says organisers can read notes', async () => {
    expect(await printed('help')).toContain('Organisers can read every --note on the website');
  });
});

describe('mode groups (spec 019)', () => {
  const rulesOf = async (id: string) =>
    JSON.parse((await dbA.first<{ rules_json: string }>(sql`SELECT rules_json FROM games WHERE id = ${id}`))!.rules_json) as GameRules;
  const printed = () =>
    vi
      .mocked(console.log)
      .mock.calls.map((c) => String(c[0]))
      .join('\n');

  it('prepares a phone month: the choice kept, its members expanded, verifiable', async () => {
    const id = addMonths(gameId, 9);
    const prep = await run('game', 'prepare', id, '--modes', 'phone');
    expect(prep.exitCode).toBe(0);
    const rules = await rulesOf(id);
    expect(rules.modeChoice).toEqual(['phone']);
    expect(rules.modes).toEqual(expandModeChoice(['phone']).modes);
    expect(printed()).toMatch(new RegExp(`Game ${id} prepared on .*: phone, `));
    expect((await run('game', 'verify', id)).exitCode).toBe(0);
  });

  it('combines groups with modes and drops a mode a group covers', async () => {
    const digital = addMonths(gameId, 10);
    expect((await run('game', 'prepare', digital, '--modes', 'digital,FT8')).exitCode).toBe(0);
    expect((await rulesOf(digital)).modeChoice).toEqual(['digital']);
    const phoneCw = addMonths(gameId, 11);
    expect((await run('game', 'prepare', phoneCw, '--modes', 'Phone,cw')).exitCode).toBe(0);
    const rules = await rulesOf(phoneCw);
    expect(rules.modeChoice).toEqual(['phone', 'CW']);
    expect(rules.modes).toContain('CW');
  });

  it('refuses all with anything else, and the words other and picture, creating nothing', async () => {
    const id = addMonths(gameId, 12);
    for (const bad of ['all,phone', 'other', 'picture']) {
      const r = await run('game', 'prepare', id, '--modes', bad);
      expect(r.exitCode).toBe(2);
    }
    expect(await dbA.first(sql`SELECT id FROM games WHERE id = ${id}`)).toBeNull();
  });

  it('prepares a month with named modes exactly as before', async () => {
    const id = addMonths(gameId, 13);
    expect((await run('game', 'prepare', id, '--modes', 'FT8,FT4')).exitCode).toBe(0);
    const rules = await rulesOf(id);
    expect(rules.modes).toEqual(['FT8', 'FT4']);
    expect(rules).not.toHaveProperty('modeChoice');
  });

  describe('set-modes with groups', () => {
    const id = addMonths(gameId, 14);
    const at = monthWindow(id)!.start + 60;
    const addQso = (fp: string, mode: string) =>
      dbA.exec([
        sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
            VALUES (1, ${id}, ${fp}, 'DL1ABC', 'station_callsign', ${`OK1${fp}`}, ${at}, '40m', ${mode}, 'JO70', 'imp1', 'imp1', ${now})`,
      ]);
    const lastAudit = async () =>
      JSON.parse(
        (await dbA.first<{ details_json: string }>(
          sql`SELECT details_json FROM audit_log WHERE action = 'game.set_modes' AND subject = ${id} ORDER BY id DESC LIMIT 1`,
        ))!.details_json,
      ) as Record<string, unknown>;
    const modesOf = async () => (await dbA.query<{ mode: string }>(sql`SELECT mode FROM qsos WHERE game_id = ${id} ORDER BY mode`)).map((r) => r.mode);

    it('widens SSB to phone and narrows it back, audited with the choice and the lists', async () => {
      expect((await run('game', 'prepare', id, '--modes', 'SSB')).exitCode).toBe(0);
      await addQso('a', 'SSB');
      vi.mocked(console.log).mockClear();
      const widen = await run('game', 'set-modes', id, 'phone', '--confirm', id);
      expect(widen.exitCode).toBe(0);
      expect(await rulesOf(id)).toMatchObject({ modeChoice: ['phone'], modes: expandModeChoice(['phone']).modes });
      expect(await modesOf()).toEqual(['SSB']);
      expect(printed()).toContain('Ask players to upload their logs again');
      expect(await lastAudit()).toMatchObject({ from: ['SSB'], to: ['phone'], fromModes: ['SSB'], toModes: expandModeChoice(['phone']).modes });
      expect((await run('game', 'verify', id)).exitCode).toBe(0);

      await addQso('b', 'FM');
      await addQso('c', 'DIGITALVOICE');
      vi.mocked(console.log).mockClear();
      const narrow = await run('game', 'set-modes', id, 'SSB', '--confirm', id);
      expect(narrow.data).toMatchObject({ changed: true, deletedQsos: 2 });
      expect(await modesOf()).toEqual(['SSB']);
      const rules = await rulesOf(id);
      expect(rules.modes).toEqual(['SSB']);
      expect(rules).not.toHaveProperty('modeChoice');
      expect(printed()).not.toContain('Ask players to upload their logs again');
      expect(await lastAudit()).toMatchObject({ from: ['phone'], to: ['SSB'], fromModes: expandModeChoice(['phone']).modes, toModes: ['SSB'] });
      expect((await run('game', 'set-modes', id, 'SSB', '--confirm', id)).data).toMatchObject({ changed: false });
    });

    it('writes exactly the old audit entry when no group is involved', async () => {
      expect((await run('game', 'set-modes', id, 'FT8,SSB', '--confirm', id)).exitCode).toBe(0);
      const a = await lastAudit();
      expect(a).toMatchObject({ from: ['SSB'], to: ['FT8', 'SSB'] });
      expect(a).not.toHaveProperty('fromModes');
      expect(a).not.toHaveProperty('toModes');
    });

    it('expands a group choice in the default rules, and refuses a reserved word', async () => {
      const file = join(root, 'default-rules.json');
      writeFileSync(file, JSON.stringify({ ...(await rulesOf(id)), modeChoice: ['phone', 'FT8'], modes: ['SSB'] }));
      expect((await run('settings', 'set', 'game.defaultRules', `@${file}`, '--confirm', 'game.defaultRules')).exitCode).toBe(0);
      const stored = JSON.parse(
        (await dbA.first<{ value_json: string }>(sql`SELECT value_json FROM settings WHERE key = 'game.defaultRules'`))!.value_json,
      ) as GameRules;
      expect(stored).toMatchObject(expandModeChoice(['phone', 'FT8']));
      writeFileSync(file, JSON.stringify({ ...stored, modeChoice: ['other'] }));
      expect((await run('settings', 'set', 'game.defaultRules', `@${file}`, '--confirm', 'game.defaultRules')).exitCode).toBe(2);
    });
  });
});
