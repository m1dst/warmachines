/**
 * npm run migrations:check — validates version-controlled D1 migrations:
 *  - file names are NNNN_snake_case.sql, numbered contiguously from 0001
 *  - no destructive statements without an explicit `-- allow-destructive: <reason>` marker
 *  - all migrations apply cleanly to a brand-new local D1 (isolated temp state)
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { D1 } from './lib/d1.js';

const dir = 'migrations';
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort();
let problems = 0;
files.forEach((f, i) => {
  const m = /^(\d{4})_[a-z0-9_]+\.sql$/.exec(f);
  if (!m) {
    console.error(`✗ ${f}: name must be NNNN_snake_case.sql`);
    problems++;
  } else if (Number(m[1]) !== i + 1) {
    console.error(`✗ ${f}: expected number ${String(i + 1).padStart(4, '0')} (migrations must be contiguous)`);
    problems++;
  }
  const sql = readFileSync(join(dir, f), 'utf8');
  if (/\b(DROP\s+TABLE|DROP\s+COLUMN|DELETE\s+FROM)\b/i.test(sql.replace(/--.*$/gm, '')) && !/--\s*allow-destructive:/i.test(sql)) {
    console.error(`✗ ${f}: destructive statement without "-- allow-destructive: <reason>" (needs review + documented rollback)`);
    problems++;
  }
});
if (problems) process.exit(1);

const state = mkdtempSync(join(tmpdir(), 'wm-migrations-'));
try {
  const db = new D1({ target: 'local', persistTo: state });
  await db.applyMigrations();
  const applied = await db.query<{ name: string }>('SELECT name FROM d1_migrations ORDER BY id');
  if (applied.length !== files.length) throw new Error(`applied ${applied.length} of ${files.length} migrations`);
  const tables = (await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")).map((t) => t.name);
  for (const t of ['players', 'credentials', 'sessions', 'games', 'machines', 'qsos', 'imports', 'import_batches', 'game_results', 'settings', 'audit_log']) {
    if (!tables.includes(t)) throw new Error(`table ${t} missing after migrations`);
  }
  console.log(`✓ ${files.length} migration(s) valid and applied to a fresh database (${tables.length} tables)`);
} finally {
  rmSync(state, { recursive: true, force: true });
}
