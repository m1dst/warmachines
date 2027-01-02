/**
 * npm run backup -- [--env local|remote] [--out backups/] [--encrypt] [--suffix text] [--json]
 *
 * Backs up the War Machines D1 database with radio-kit (spec 011-adopt-radio-kit): a SQL export
 * and a manifest (`<name>.manifest.json`: sha256, size, row counts, migrations, versions).
 * `--encrypt` produces a `.wmbak` (the kit's AES-256-GCM layout with War Machines' magic) and
 * keeps no plaintext. See docs/BACKUP_RESTORE.md.
 */
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { createBackup as kitCreateBackup, validatePassphrase, type BackupManifest } from '@sdarc/radio-kit/ops';
import { parseArgs } from './lib/args.js';
import { CliError, EXIT, askHidden, describeError, isMain, resolveTarget, targetLine, usage, type TargetInfo } from './lib/cli.js';
import type { D1 } from './lib/d1.js';
import { backupProduct } from './lib/product.js';

export { manifestPathFor, type BackupManifest } from '@sdarc/radio-kit/ops';

/** Tables whose row counts are compared by the tests (the kit's manifest counts every table). */
export const COUNTED_TABLES = [
  'players',
  'player_aliases',
  'organisers',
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
  'audit_log',
] as const;

/** Row counts for the counted tables that exist in the database. */
export async function rowCounts(db: D1): Promise<Record<string, number>> {
  const existing = new Set((await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name));
  const tables = COUNTED_TABLES.filter((t) => existing.has(t));
  if (tables.length === 0) return {};
  const row = await db.first<Record<string, number>>(`SELECT ${tables.map((t) => `(SELECT COUNT(*) FROM "${t}") AS "${t}"`).join(', ')}`);
  return Object.fromEntries(tables.map((t) => [t, row?.[t] ?? 0]));
}

/** Refuses an output directory inside the repository unless git ignores it. */
export function assertSafeOutDir(dir: string): void {
  const rel = relative(process.cwd(), resolve(dir));
  if (rel.startsWith('..') || isAbsolute(rel)) return; // outside the repository
  const probe = join(rel || '.', 'probe.sql');
  const r = spawnSync('git', ['check-ignore', '-q', probe], { cwd: process.cwd() });
  if (r.error) return; // git unavailable: cannot check
  if (r.status !== 0)
    throw new CliError(
      'UNSAFE_OUTPUT_DIR',
      `${dir} is inside the repository but not gitignored; backups contain personal data. Use backups/ or a directory outside the repository.`,
      EXIT.USAGE,
    );
}

/** Passphrase from WM_BACKUP_PASSPHRASE or an interactive hidden prompt (entered twice). */
export async function obtainPassphrase(confirm: boolean): Promise<string> {
  const env = process.env.WM_BACKUP_PASSPHRASE;
  if (env) {
    validatePassphrase(env);
    return env;
  }
  const first = await askHidden('Backup passphrase: ');
  validatePassphrase(first);
  if (confirm && (await askHidden('Repeat passphrase: ')) !== first) throw new CliError('PASSPHRASE_MISMATCH', 'Passphrases did not match.', EXIT.USAGE);
  return first;
}

export interface BackupOptions {
  db: D1;
  target: TargetInfo;
  outDir: string;
  encrypt: boolean;
  passphrase?: string;
  suffix?: string;
  log?: (msg: string) => void;
}

/** A backup of the target with radio-kit, in War Machines' format (`wm-<env>-<database>-<time>`). */
export async function createBackup(o: BackupOptions): Promise<{ file: string; manifestPath: string; manifest: BackupManifest }> {
  const log = o.log ?? ((m: string) => console.error(m));
  assertSafeOutDir(o.outDir);
  if (o.encrypt && !o.passphrase) throw new CliError('PASSPHRASE_REQUIRED', 'A passphrase is required for --encrypt.', EXIT.USAGE);
  log(`• Exporting ${o.target.databaseName} (${o.target.env})…`);
  // The kit opens its own binding on the same database; close ours first.
  await o.db.close();
  const r = await kitCreateBackup({
    product: backupProduct(),
    configPath: o.target.config,
    binding: 'DB',
    remote: o.target.env === 'remote',
    ...(o.db.persistTo ? { persistTo: join(o.db.persistTo, 'v3') } : {}),
    outDir: o.outDir,
    database: o.target.databaseName,
    ...(o.encrypt && o.passphrase ? { passphrase: o.passphrase } : {}),
    ...(o.suffix ? { suffix: o.suffix } : {}),
  });
  return { file: r.file, manifestPath: r.manifestFile, manifest: r.manifest };
}

export const PLAINTEXT_WARNING =
  'WARNING: this backup is NOT encrypted. It contains personal data (callsigns, logs) and credential verifiers.\n' +
  '         Store it securely (never in git, chat or public cloud folders) or re-run with --encrypt.';

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  const json = args.flags.json === true;
  let db: D1 | null = null;
  try {
    if (args.flags.help === true) {
      console.log('Usage: npm run backup -- [--env local|remote] [--out backups/] [--encrypt] [--suffix text] [--json]');
      return EXIT.OK;
    }
    const outFlag = args.flags.out ?? args.flags['out-dir'];
    if (outFlag !== undefined && typeof outFlag !== 'string') usage('--out needs a directory');
    const resolved = resolveTarget(args);
    db = resolved.db;
    const { target } = resolved;
    console.error(targetLine(target));
    const encrypt = args.flags.encrypt === true;
    const passphrase = encrypt ? await obtainPassphrase(true) : undefined;
    const suffix = typeof args.flags.suffix === 'string' ? args.flags.suffix : undefined;
    const { file, manifestPath, manifest } = await createBackup({
      db,
      target,
      outDir: outFlag ?? 'backups',
      encrypt,
      ...(passphrase ? { passphrase } : {}),
      ...(suffix ? { suffix } : {}),
    });
    if (json) console.log(JSON.stringify({ ok: true, file, manifestPath, manifest }, null, 2));
    else {
      console.log(`✔ Backup written: ${file} (${statSync(file).size} bytes)`);
      console.log(`  Manifest:  ${manifestPath}`);
      console.log(`  SQL sha256 ${manifest.sha256}`);
      console.log(
        `  Rows:      ${Object.entries(manifest.rowCounts)
          .map(([k, v]) => `${k}=${v}`)
          .join(' ')}`,
      );
      console.log(`  Migrations ${manifest.migrations.join(', ') || '(none)'}`);
    }
    if (!encrypt) console.error(`\n${PLAINTEXT_WARNING}`);
    else console.error('\nKeep the passphrase separately from the backup: without it the backup cannot be restored.');
    return EXIT.OK;
  } catch (e) {
    const err = describeError(e);
    if (json) console.log(JSON.stringify({ ok: false, error: { code: err.code, message: err.message } }));
    else console.error(`✖ ${err.code}: ${err.message}`);
    return err.exitCode;
  } finally {
    await db?.close();
  }
}

if (isMain(import.meta.url)) main(process.argv.slice(2)).then((c) => process.exit(c));
