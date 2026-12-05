/**
 * npm run migrations:check -- [--base <sha>]: validates version-controlled D1 migrations
 * (constitution: forward-only; spec 008 FR-822, FR-826; research R12):
 *  1. file names are NNNN_snake_case.sql, numbered contiguously from 0001
 *  2. no destructive statements without an explicit `-- allow-destructive: <reason>` marker
 *  3. with --base (or MIGRATIONS_BASE): existing migrations are never modified, renamed or
 *     deleted between <base> and HEAD; only new files may be added
 *  4. all migrations apply cleanly to a brand-new local D1 and `PRAGMA foreign_key_check` is empty
 * Exit: 0 valid, 1 problems found.
 */
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrationProblems, resolveBase } from '@sdarc/radio-kit/ops';
import { parseArgs, str } from './lib/args.js';
import { isMain } from './lib/cli.js';
import { D1 } from './lib/d1.js';

export const MIGRATIONS_DIR = 'migrations';
export const REQUIRED_TABLES = [
  'players',
  'credentials',
  'sessions',
  'games',
  'machines',
  'qsos',
  'imports',
  'import_batches',
  'game_results',
  'settings',
  'audit_log',
];

// Spec 011-adopt-radio-kit: naming, destructive and forward-only rules are radio-kit's.
export { destructiveProblem, forwardOnlyProblems, namingProblems } from '@sdarc/radio-kit/ops';

export async function main(argv: string[], cwd = process.cwd()): Promise<number> {
  const args = parseArgs(argv);
  const files = readdirSync(join(cwd, MIGRATIONS_DIR))
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const baseArg = str(args, 'base') ?? process.env.MIGRATIONS_BASE;
  const base = resolveBase(baseArg, cwd);
  const problems = await migrationProblems({
    dir: MIGRATIONS_DIR,
    cwd,
    ...(baseArg ? { base: baseArg } : {}),
    freshApply: false,
    note: (m) => console.warn(`! ${m}`),
  });
  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    return 1;
  }

  const state = mkdtempSync(join(tmpdir(), 'wm-migrations-'));
  const db = new D1({ target: 'local', persistTo: state });
  try {
    await db.applyMigrations();
    const applied = await db.query<{ name: string }>('SELECT name FROM d1_migrations ORDER BY id');
    if (applied.length !== files.length) throw new Error(`applied ${applied.length} of ${files.length} migrations`);
    const tables = (await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")).map((t) => t.name);
    const missing = REQUIRED_TABLES.filter((t) => !tables.includes(t));
    if (missing.length) throw new Error(`table(s) missing after migrations: ${missing.join(', ')}`);
    const fk = await db.query('PRAGMA foreign_key_check');
    if (fk.length) throw new Error(`PRAGMA foreign_key_check reported ${fk.length} violation(s): ${JSON.stringify(fk.slice(0, 5))}`);
    console.log(
      `✓ ${files.length} migration(s) valid${base ? `, forward-only since ${base.slice(0, 12)}` : ''}, applied to a fresh database (${tables.length} tables, no FK violations)`,
    );
    return 0;
  } catch (e) {
    console.error(`✗ ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  } finally {
    await db.close();
    rmSync(state, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) main(process.argv.slice(2)).then((code) => process.exit(code));
