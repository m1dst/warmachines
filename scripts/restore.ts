/**
 * npm run restore -- --file <path> [--env local|remote] [--persist-to <dir>] [--force-overwrite]
 *                    [--confirm <dbname>] [--backup-dir backups/] [--dry-run] [--json]
 *
 * Restores a `npm run backup` file (.sql or encrypted .wmbak) into a D1 database:
 *  1. decrypt (.wmbak) and verify the SQL sha256 against the manifest;
 *  2. classify the target: a target holding any player/game/QSO rows is refused unless
 *     --force-overwrite AND the database name is typed (or --confirm <dbname>);
 *  3. non-empty targets get an automatic pre-restore backup first;
 *  4. drop all War Machines tables and d1_migrations (FK-safe order) and execute the dump;
 *  5. verify row counts and migrations against the manifest.
 * D1 Time Travel (`wrangler d1 time-travel info|restore`) is the second recovery path; see
 * docs/BACKUP_RESTORE.md.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from './lib/args.js';
import { DecryptError, MAGIC, decryptBackup } from './lib/backup-crypto.js';
import { EXIT, askHidden, confirmTyped, describeError, isMain, refuse, resolveTarget, targetLine, usage } from './lib/cli.js';
import { sql, type D1 } from './lib/d1.js';
import { createBackup, manifestPathFor, migrationsList, rowCounts, sha256, type BackupManifest } from './backup.js';
import { wrangler } from './lib/wrangler.js';

/** Drop order: children before parents so foreign keys never block a DROP. */
export const DROP_ORDER = [
  'import_batches',
  'imports',
  'game_results',
  'qsos',
  'machines',
  'sessions',
  'credentials',
  'player_aliases',
  'games',
  'players',
  'registration_allowlist',
  'settings',
  'rate_limits',
  'audit_log',
  'd1_migrations',
];

export type TargetClass = 'empty' | 'schema-only' | 'has-data';

export async function classifyTarget(db: D1): Promise<{ cls: TargetClass; tables: string[]; counts: Record<string, number> }> {
  const tables = (
    await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
  ).map((r) => r.name);
  if (tables.length === 0) return { cls: 'empty', tables, counts: {} };
  const counts = await rowCounts(db);
  const hasData = (counts.players ?? 0) + (counts.games ?? 0) + (counts.qsos ?? 0) > 0;
  return { cls: hasData ? 'has-data' : 'schema-only', tables, counts };
}

/** DROP statements for every existing user table, known tables in FK-safe order first. */
export function dropStatements(tables: string[]): string[] {
  const known = DROP_ORDER.filter((t) => tables.includes(t));
  const others = tables.filter((t) => !DROP_ORDER.includes(t));
  return [...others, ...known].map((t) => `DROP TABLE IF EXISTS "${t.replace(/"/g, '""')}";`);
}

export interface RestoreReport {
  ok: boolean;
  file: string;
  target: string;
  targetClass: TargetClass;
  preRestoreBackup: string | null;
  checksum: 'verified' | 'no-manifest';
  rowCounts: { table: string; expected: number | null; actual: number; ok: boolean }[];
  migrations: { expected: string[] | null; actual: string[]; ok: boolean };
}

async function readPassphrase(): Promise<string> {
  return process.env.WM_BACKUP_PASSPHRASE || (await askHidden('Backup passphrase: '));
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  const json = args.flags.json === true;
  const log = (m: string) => console.error(m);
  const tmp = mkdtempSync(join(tmpdir(), 'wm-restore-'));
  try {
    if (args.flags.help === true) {
      console.log('Usage: npm run restore -- --file <backup.sql|backup.wmbak> [--env local|remote] [--force-overwrite] [--confirm <dbname>] [--dry-run]');
      return EXIT.OK;
    }
    const fileArg = typeof args.flags.file === 'string' ? args.flags.file : args._[0];
    if (!fileArg) usage('--file <backup> is required');
    const file = resolve(fileArg);
    if (!existsSync(file)) usage(`Backup file not found: ${file}`);

    // 1. Manifest + decryption + checksum.
    const manifestPath = manifestPathFor(file);
    const manifest = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as BackupManifest) : null;
    if (!manifest) log(`WARNING: no manifest found (${manifestPath}); checksum and row counts cannot be verified.`);
    const raw = readFileSync(file);
    if (manifest && manifest.fileSha256 && sha256(raw) !== manifest.fileSha256)
      refuse('BACKUP_CHECKSUM_MISMATCH', 'The backup file does not match its manifest (corrupted or replaced).');
    const encrypted = raw.subarray(0, MAGIC.length).equals(MAGIC);
    let passphrase: string | undefined;
    let plain: Buffer = raw;
    if (encrypted) {
      passphrase = await readPassphrase();
      try {
        plain = decryptBackup(raw, passphrase);
      } catch (e) {
        if (e instanceof DecryptError) refuse('BACKUP_DECRYPT_FAILED', e.message);
        throw e;
      }
    }
    if (manifest && sha256(plain) !== manifest.sqlSha256) refuse('BACKUP_CHECKSUM_MISMATCH', 'The SQL content does not match the manifest sha256.');
    if (!/CREATE TABLE/i.test(plain.subarray(0, 1_000_000).toString('utf8')))
      refuse('BACKUP_INVALID', 'The backup does not look like a War Machines D1 export (no CREATE TABLE).');
    log(
      `✔ Backup ${manifest ? 'checksum verified' : 'readable'}${manifest ? ` (created ${manifest.createdAt} from ${manifest.env} ${manifest.databaseName})` : ''}.`,
    );

    // 2. Target classification and confirmations.
    const { db, target } = resolveTarget(args);
    log(targetLine(target));
    const { cls, tables, counts } = await classifyTarget(db);
    log(
      `Target database "${target.databaseName}" classified as ${cls}${
        cls === 'empty'
          ? ''
          : ` (${Object.entries(counts)
              .map(([k, v]) => `${k}=${v}`)
              .join(' ')})`
      }.`,
    );
    if (args.flags['dry-run'] === true) {
      log('Dry run: nothing changed.');
      return EXIT.OK;
    }
    if (cls === 'has-data') {
      if (args.flags['force-overwrite'] !== true)
        refuse(
          'TARGET_NOT_EMPTY',
          `"${target.databaseName}" already contains players, games or QSOs. Re-run with --force-overwrite to replace ALL of its data (a pre-restore backup is taken first).`,
        );
      await confirmTyped(args, target.databaseName, `ALL data in "${target.databaseName}" (${target.env}) will be replaced by the backup.`);
    } else if (target.env === 'remote') {
      await confirmTyped(args, target.databaseName, `Restore into remote database "${target.databaseName}".`);
    }

    // 3. Safety nets: Time Travel bookmark (remote) and pre-restore backup (non-empty targets).
    if (target.env === 'remote') {
      const tt = await wrangler(['d1', 'time-travel', 'info', 'DB', '-c', target.config, '--json'], { allowFailure: true });
      log(
        tt.code === 0
          ? `Time Travel bookmark before restore (undo handle): ${tt.stdout.trim().slice(0, 300)}`
          : 'Could not read the Time Travel bookmark; continuing with the pre-restore backup only.',
      );
    }
    let preRestore: string | null = null;
    if (cls === 'has-data') {
      const pre = await createBackup({
        db,
        target,
        outDir: typeof args.flags['backup-dir'] === 'string' ? args.flags['backup-dir'] : 'backups',
        encrypt: encrypted,
        ...(passphrase ? { passphrase } : {}),
        suffix: 'prerestore',
        log,
      });
      preRestore = pre.file;
      log(`✔ Pre-restore backup: ${pre.file}`);
    }

    // 4. Drop and load in one SQL file.
    const sqlFile = join(tmp, 'restore.sql');
    writeFileSync(sqlFile, Buffer.concat([Buffer.from(dropStatements(tables).join('\n') + '\n'), plain, Buffer.from('\n')]));
    log('• Replacing database contents…');
    await db.executeFile(sqlFile);

    // 5. Verification.
    const actual = await rowCounts(db);
    const expected = manifest?.rowCounts ?? null;
    const names = [...new Set([...Object.keys(expected ?? {}), ...Object.keys(actual)])];
    const rows = names.map((t) => {
      const e = expected ? (expected[t] ?? null) : null;
      const a = actual[t] ?? 0;
      return { table: t, expected: e, actual: a, ok: e === null || e === a };
    });
    const mig = await migrationsList(db);
    const migOk = !manifest || JSON.stringify(manifest.migrations) === JSON.stringify(mig);
    const report: RestoreReport = {
      ok: rows.every((r) => r.ok) && migOk,
      file,
      target: `${target.databaseName} (${target.env})`,
      targetClass: cls,
      preRestoreBackup: preRestore,
      checksum: manifest ? 'verified' : 'no-manifest',
      rowCounts: rows,
      migrations: { expected: manifest?.migrations ?? null, actual: mig, ok: migOk },
    };
    if (report.ok) {
      await db.exec([
        sql`INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (${Math.floor(Date.now() / 1000)}, 'organiser', 'restore.completed', NULL, ${JSON.stringify({ sourceFile: manifest?.file ?? null, sourceCreatedAt: manifest?.createdAt ?? null, targetClass: cls })})`,
      ]);
    }
    if (json) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(report.ok ? '✔ Restore completed and verified.' : '✖ Restore finished but verification FAILED.');
      for (const r of rows) console.log(`  ${r.ok ? '✔' : '✖'} ${r.table.padEnd(24)} expected ${r.expected ?? '?'}  actual ${r.actual}`);
      console.log(`  ${migOk ? '✔' : '✖'} migrations ${mig.join(', ') || '(none)'}`);
      if (!report.ok && preRestore) console.log(`  Previous data is in the pre-restore backup: ${preRestore}`);
      console.log('Next: run `npm run deploy` (remote) or `npm run dev` (local) — pending migrations are applied automatically.');
    }
    return report.ok ? EXIT.OK : EXIT.DIFFERENCES;
  } catch (e) {
    const err = describeError(e);
    if (json) console.log(JSON.stringify({ ok: false, error: { code: err.code, message: err.message } }));
    else console.error(`✖ ${err.code}: ${err.message}`);
    return err.exitCode;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) main(process.argv.slice(2)).then((c) => process.exit(c));
