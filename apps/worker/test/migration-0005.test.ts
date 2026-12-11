/**
 * Migration 0005 (spec 015, ADR-0025) rebuilds `games` and `machines` to widen the game id CHECK.
 * It must keep every row of every table, leave no dangling foreign key, and keep the machines
 * cascade, on a database that already holds games, contacts, results and summaries.
 */
import { applyD1Migrations, env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

declare global {
  namespace Cloudflare {
    interface Env {
      MIGRATION_DB: D1Database;
    }
  }
}

const TABLES = [
  'players',
  'player_aliases',
  'credentials',
  'sessions',
  'registration_allowlist',
  'games',
  'machines',
  'imports',
  'import_batches',
  'qsos',
  'game_results',
  'game_summaries',
  'settings',
  'rate_limits',
  'audit_log',
  'activity_cache',
];

async function dump(db: D1Database): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    // rowid order is stable across the rebuild because rows are copied in rowid order.
    const { results } = await db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all();
    out[t] = results.map((r) => {
      const { replaces_game_id: _ignored, ...rest } = r as Record<string, unknown>;
      return rest;
    });
  }
  return out;
}

async function seed(db: D1Database): Promise<void> {
  const nov = Date.UTC(2026, 10, 1) / 1000;
  const dec = Date.UTC(2026, 11, 1) / 1000;
  const jan = Date.UTC(2027, 0, 1) / 1000;
  await db.batch([
    db
      .prepare("INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (1, 'DL1ABC', 'active', ?1, ?1), (2, 'G4XYZ', 'active', ?1, ?1)")
      .bind(nov),
    ...[
      ['2026-11', nov, dec, nov - 100, dec + 300],
      ['2026-12', dec, jan, dec - 100, null],
    ].map(([id, start, end, created, fin]) =>
      db
        .prepare(
          `INSERT INTO games (id, starts_at, ends_at, submission_closes_at, rules_json, rules_hash, engine_version, fleet_seed, fleet_commitment, created_at, created_by, finalised_at, fleet_revealed)
           VALUES (?1, ?2, ?3, ?4, '{"qsoAllowance":250}', 'hash-' || ?1, '1.0.0', 'seed-' || ?1, 'commit-' || ?1, ?5, 'system', ?6, ?7)`,
        )
        .bind(id, start, end, (end as number) + 3 * 86400, created, fin, fin === null ? 0 : 1),
    ),
    ...['2026-11', '2026-12'].flatMap((g) =>
      [1, 2, 3].map((o) =>
        db
          .prepare("INSERT INTO machines (game_id, ordinal, type, name, length, cells_json) VALUES (?1, ?2, 'tank', 'Tank', 2, ?3)")
          .bind(g, o, `[${o},${o + 1}]`),
      ),
    ),
    db
      .prepare(
        "INSERT INTO imports (id, player_id, client_token, mode, status, batch_count, created_at, updated_at) VALUES ('imp-1', 1, 'tok-1', 'merge', 'completed', 1, ?1, ?1)",
      )
      .bind(nov + 10),
    ...[
      [1, '2026-11', 'fp-1', nov + 3600],
      [2, '2026-11', 'fp-2', nov + 7200],
      [1, '2026-12', 'fp-3', dec + 3600],
    ].map(([pid, g, fp, at]) =>
      db
        .prepare(
          `INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at, received_at)
           VALUES (?1, ?2, ?3, 'DL1ABC', 'station_callsign', 'OK1AA', ?4, '20m', 'FT8', 'JO60', 'imp-1', 'imp-1', ?4, ?4)`,
        )
        .bind(pid, g, fp, at),
    ),
    ...[
      [1, '2026-11', 1],
      [2, '2026-11', 2],
      [1, '2026-12', null],
    ].map(([pid, g, rank]) =>
      db
        .prepare(
          `INSERT INTO game_results (game_id, player_id, eligible_qsos, consumed_qsos, on_board_contacts, unique_shots, duplicate_square_contacts, missing_locator, out_of_board, hits, machines_destroyed, score, achievements_json, recalculated_at, final_rank)
           VALUES (?1, ?2, 1, 1, 1, 1, 0, 0, 0, 1, 0, 1, '[]', ?3, ?4)`,
        )
        .bind(g, pid, nov, rank),
    ),
    db.prepare("INSERT INTO game_summaries (game_id, summary_json, engine_version, created_at) VALUES ('2026-11', '{}', '1.0.0', ?1)").bind(dec + 300),
  ]);
}

describe('migration 0005 (replacement games)', () => {
  it('keeps every row, widens the id check and keeps the machines cascade', async () => {
    const db = env.MIGRATION_DB;
    const all = env.TEST_MIGRATIONS;
    const at = all.findIndex((m) => m.name.startsWith('0005_'));
    expect(at).toBeGreaterThan(0);
    await applyD1Migrations(db, all.slice(0, at));
    await seed(db);
    const before = await dump(db);
    expect(before.qsos).toHaveLength(3);
    expect(before.machines).toHaveLength(6);

    // Up to and including 0005 only: later migrations may add columns, which this check is not about.
    await applyD1Migrations(db, all.slice(0, at + 1));

    expect(await dump(db)).toEqual(before);
    const indexes = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
    expect(indexes.results.map((r) => r.name)).toEqual(
      expect.arrayContaining(['idx_qsos_game_player_time', 'idx_results_board', 'uq_games_replaces', 'idx_imports_player']),
    );
    const leftovers = await db.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%_new'").all();
    expect(leftovers.results).toEqual([]);
    const fk = await db.prepare('PRAGMA foreign_key_check').all();
    expect(fk.results).toEqual([]);
    const games = await db.prepare('SELECT id, replaces_game_id FROM games ORDER BY id').all();
    expect(games.results).toEqual([
      { id: '2026-11', replaces_game_id: null },
      { id: '2026-12', replaces_game_id: null },
    ]);

    const insert = (id: string, replaces: string | null) =>
      db
        .prepare(
          `INSERT INTO games (id, starts_at, ends_at, submission_closes_at, rules_json, rules_hash, engine_version, fleet_seed, fleet_commitment, created_at, created_by, replaces_game_id)
           VALUES (?1, 1, 2, 3, '{}', 'h', '1.0.0', 's', 'c', 1, 'organiser', ?2)`,
        )
        .bind(id, replaces)
        .run();
    await insert('2026-12b', '2026-12');
    await expect(insert('2026-12j', null)).rejects.toThrow();
    await expect(insert('2026-13x', null)).rejects.toThrow();
    // One successor per game.
    await expect(insert('2026-12c', '2026-12')).rejects.toThrow();
    // Must name a real game.
    await expect(insert('2026-12d', '2025-01')).rejects.toThrow();

    // The machines foreign key and its cascade point at the new games table.
    await db.prepare("INSERT INTO machines (game_id, ordinal, type, name, length, cells_json) VALUES ('2026-12b', 1, 'tank', 'Tank', 2, '[1,2]')").run();
    await expect(
      db.prepare("INSERT INTO machines (game_id, ordinal, type, name, length, cells_json) VALUES ('2030-01', 1, 'tank', 'Tank', 2, '[1,2]')").run(),
    ).rejects.toThrow();
    await db.prepare("DELETE FROM games WHERE id = '2026-12b'").run();
    const left = await db.prepare("SELECT COUNT(*) AS n FROM machines WHERE game_id = '2026-12b'").first<{ n: number }>();
    expect(left?.n).toBe(0);
    // Contacts still refer to games.
    await expect(
      db
        .prepare(
          `INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, first_import_id, last_import_id, created_at)
           VALUES (1, '2030-01', 'fp-x', 'DL1ABC', 'station_callsign', 'OK1AA', 1, '20m', 'FT8', 'imp-1', 'imp-1', 1)`,
        )
        .run(),
    ).rejects.toThrow();
  });
});
