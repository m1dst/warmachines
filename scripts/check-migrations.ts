/**
 * npm run migrations:check -- [--base <sha>] — validates version-controlled D1 migrations
 * (constitution: forward-only; spec 008 FR-822, FR-826; research R12):
 *  1. file names are NNNN_snake_case.sql, numbered contiguously from 0001
 *  2. no destructive statements without an explicit `-- allow-destructive: <reason>` marker
 *  3. with --base (or MIGRATIONS_BASE): existing migrations are never modified, renamed or
 *     deleted between <base> and HEAD — only new files may be added
 *  4. all migrations apply cleanly to a brand-new local D1 and `PRAGMA foreign_key_check` is empty
 * Exit: 0 valid, 1 problems found.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, str } from './lib/args.js';
import { isMain } from './lib/cli.js';
import { D1 } from './lib/d1.js';
import { changedFiles, resolveBase, type ChangedFile } from './lib/git.js';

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

/** Naming and numbering problems for the sorted list of migration file names. */
export function namingProblems(files: string[]): string[] {
  const problems: string[] = [];
  [...files].sort().forEach((f, i) => {
    const m = /^(\d{4})_[a-z0-9_]+\.sql$/.exec(f);
    if (!m) problems.push(`${f}: name must be NNNN_snake_case.sql`);
    else if (Number(m[1]) !== i + 1) problems.push(`${f}: expected number ${String(i + 1).padStart(4, '0')} (migrations must be contiguous)`);
  });
  return problems;
}

/** A problem message if the SQL contains a destructive statement without an allow marker. */
export function destructiveProblem(file: string, sql: string): string | null {
  const code = sql.replace(/--.*$/gm, '');
  if (/\b(DROP\s+TABLE|DROP\s+COLUMN|DELETE\s+FROM)\b/i.test(code) && !/--\s*allow-destructive:/i.test(sql))
    return `${file}: destructive statement without "-- allow-destructive: <reason>" (needs review + documented rollback)`;
  return null;
}

/** Forward-only rule: between base and HEAD, files under migrations/ may only be added. */
export function forwardOnlyProblems(changes: ChangedFile[]): string[] {
  return changes
    .filter((c) => c.status !== 'A')
    .map((c) => {
      const what = c.status === 'D' ? 'deleted' : c.status === 'M' ? 'modified' : `changed (${c.status})`;
      return `${c.path}: existing migration ${what} — migrations are forward-only; add a new migration instead`;
    });
}

export async function main(argv: string[], cwd = process.cwd()): Promise<number> {
  const args = parseArgs(argv);
  const dir = join(cwd, MIGRATIONS_DIR);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const problems = [...namingProblems(files)];
  for (const f of files) {
    const p = destructiveProblem(f, readFileSync(join(dir, f), 'utf8'));
    if (p) problems.push(p);
  }

  const baseArg = str(args, 'base') ?? process.env.MIGRATIONS_BASE;
  const base = resolveBase(baseArg, cwd);
  if (base) {
    problems.push(...forwardOnlyProblems(changedFiles(base, cwd, [MIGRATIONS_DIR])));
  } else if (baseArg) {
    console.warn(`! Base ${baseArg} not available (new branch or shallow clone); forward-only check skipped.`);
  }

  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    return 1;
  }

  const state = mkdtempSync(join(tmpdir(), 'wm-migrations-'));
  try {
    const db = new D1({ target: 'local', persistTo: state });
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
    rmSync(state, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) main(process.argv.slice(2)).then((code) => process.exit(code));
