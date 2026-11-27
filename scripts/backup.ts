/**
 * npm run backup -- [--env local|remote] [--out backups/] [--encrypt] [--suffix text] [--json]
 *
 * Exports the War Machines D1 database with `wrangler d1 export` and writes a manifest
 * (`<name>.manifest.json`: sha256 of the SQL, sizes, row counts, migrations, versions).
 * `--encrypt` produces a `.wmbak` (AES-256-GCM, scrypt key; see lib/backup-crypto.ts) and
 * removes the plaintext. See docs/BACKUP_RESTORE.md.
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { parseArgs } from './lib/args.js';
import { encryptBackup, validatePassphrase } from './lib/backup-crypto.js';
import { CliError, EXIT, askHidden, describeError, isMain, resolveTarget, targetLine, usage, type TargetInfo } from './lib/cli.js';
import type { D1 } from './lib/d1.js';
import { packageVersion } from './lib/manifest.js';
import { wrangler } from './lib/wrangler.js';

/** Tables whose row counts are recorded in the manifest and verified after restore. */
export const COUNTED_TABLES = [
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
  'settings',
  'audit_log',
] as const;

export interface BackupManifest {
  format: 'war-machines-backup/1';
  installationId: string | null;
  env: 'local' | 'remote';
  databaseName: string;
  createdAt: string;
  file: string;
  encrypted: boolean;
  sqlSha256: string;
  sqlBytes: number;
  fileSha256: string;
  fileBytes: number;
  rowCounts: Record<string, number>;
  migrations: string[];
  wranglerVersion: string;
  appVersion: string;
}

export function sha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

export function manifestPathFor(file: string): string {
  return file.replace(/\.(sql|wmbak)$/i, '') + '.manifest.json';
}

/** Row counts for the counted tables that exist in the database. */
export async function rowCounts(db: D1): Promise<Record<string, number>> {
  const existing = new Set((await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name));
  const tables = COUNTED_TABLES.filter((t) => existing.has(t));
  if (tables.length === 0) return {};
  const row = await db.first<Record<string, number>>(`SELECT ${tables.map((t) => `(SELECT COUNT(*) FROM "${t}") AS "${t}"`).join(', ')}`);
  return Object.fromEntries(tables.map((t) => [t, row?.[t] ?? 0]));
}

export async function migrationsList(db: D1): Promise<string[]> {
  try {
    return (await db.query<{ name: string }>('SELECT name FROM d1_migrations ORDER BY id')).map((r) => r.name);
  } catch {
    return [];
  }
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

function stamp(d = new Date()): string {
  return d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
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

export async function createBackup(o: BackupOptions): Promise<{ file: string; manifestPath: string; manifest: BackupManifest }> {
  const log = o.log ?? ((m: string) => console.error(m));
  assertSafeOutDir(o.outDir);
  mkdirSync(o.outDir, { recursive: true });
  const createdAt = new Date();
  const suffix = o.suffix ? `-${o.suffix.replace(/[^\w-]/g, '')}` : '';
  const base = `wm-${o.target.installationId ?? 'unknown'}-${o.target.env}-${stamp(createdAt)}${suffix}`;
  const tmp = o.encrypt ? mkdtempSync(join(tmpdir(), 'wm-backup-')) : null;
  const sqlFile = tmp ? join(tmp, `${base}.sql`) : resolve(o.outDir, `${base}.sql`);
  try {
    log(`• Exporting ${o.target.databaseName} (${o.target.env})…`);
    await o.db.exportTo(sqlFile);
    const plain = readFileSync(sqlFile);
    const [counts, migrations, version] = await Promise.all([
      rowCounts(o.db),
      migrationsList(o.db),
      wrangler(['--version']).then((r) => r.stdout.trim().split(/\s+/).pop() ?? 'unknown'),
    ]);
    let file = sqlFile;
    if (o.encrypt) {
      if (!o.passphrase) throw new CliError('PASSPHRASE_REQUIRED', 'A passphrase is required for --encrypt.', EXIT.USAGE);
      file = resolve(o.outDir, `${base}.wmbak`);
      writeFileSync(file, encryptBackup(plain, o.passphrase));
    }
    const fileBuf = readFileSync(file);
    const manifest: BackupManifest = {
      format: 'war-machines-backup/1',
      installationId: o.target.installationId,
      env: o.target.env,
      databaseName: o.target.databaseName,
      createdAt: createdAt.toISOString(),
      file: basename(file),
      encrypted: o.encrypt,
      sqlSha256: sha256(plain),
      sqlBytes: plain.length,
      fileSha256: sha256(fileBuf),
      fileBytes: fileBuf.length,
      rowCounts: counts,
      migrations,
      wranglerVersion: version,
      appVersion: packageVersion(),
    };
    const manifestPath = manifestPathFor(file);
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    return { file, manifestPath, manifest };
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
}

export const PLAINTEXT_WARNING =
  'WARNING: this backup is NOT encrypted. It contains personal data (callsigns, logs) and credential verifiers.\n' +
  '         Store it securely (never in git, chat or public cloud folders) or re-run with --encrypt.';

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  const json = args.flags.json === true;
  try {
    if (args.flags.help === true) {
      console.log('Usage: npm run backup -- [--env local|remote] [--out backups/] [--encrypt] [--suffix text] [--json]');
      return EXIT.OK;
    }
    const outFlag = args.flags.out ?? args.flags['out-dir'];
    if (outFlag !== undefined && typeof outFlag !== 'string') usage('--out needs a directory');
    const { db, target } = resolveTarget(args);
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
      console.log(`  SQL sha256 ${manifest.sqlSha256}`);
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
  }
}

if (isMain(import.meta.url)) main(process.argv.slice(2)).then((c) => process.exit(c));
