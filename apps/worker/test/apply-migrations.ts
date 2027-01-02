import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeEach } from 'vitest';
import { clearSettingsCache } from '../src/services/settings.js';

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
    }
  }
}

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

const TABLES = [
  'activity_cache',
  'audit_log',
  'rate_limits',
  'settings',
  'game_summaries',
  'game_results',
  'import_batches',
  'qsos',
  'imports',
  'machines',
  'games',
  'registration_allowlist',
  'sessions',
  'credentials',
  'player_aliases',
  'organisers',
  'players',
];

// Every test starts from an empty, fully migrated database.
beforeEach(async () => {
  await env.DB.batch(TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  clearSettingsCache();
});
