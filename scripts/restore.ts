/**
 * npm run restore -- --file <path> [--env local|remote] [--persist-to <dir>] [--force-overwrite]
 *                    [--confirm <dbname>] [--backup-dir backups/] [--dry-run] [--json]
 *
 * Restores a `npm run backup` file (.sql or encrypted .wmbak) into a D1 database with radio-kit
 * (spec 011-adopt-radio-kit):
 *  1. verify the manifest (required) and the sha256, decrypting a .wmbak first;
 *  2. refuse a backup made by a newer version (migrations this one doesn't have);
 *  3. classify the target: a target holding players, games or QSOs is refused unless
 *     --force-overwrite AND the database name is typed (or --confirm <dbname>); a remote target
 *     always needs the typed name;
 *  4. non-empty targets get an automatic pre-restore backup first;
 *  5. drop every table (children first), load the dump, apply any later migrations;
 *  6. verify row counts and migrations against the manifest.
 * D1 Time Travel (`wrangler d1 time-travel info|restore`) is the second recovery path; see
 * docs/BACKUP_RESTORE.md.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RestoreRefused, restoreBackup, type RestoreOptions, type RestoreReport } from '@sdarc/radio-kit/ops';
import { parseArgs } from './lib/args.js';
import { EXIT, askHidden, confirmTyped, describeError, isMain, refuse, resolveTarget, targetLine, usage } from './lib/cli.js';
import { sql, type D1 } from './lib/d1.js';
import { backupProduct, MIGRATIONS_DIR } from './lib/product.js';
import { wrangler } from './lib/wrangler.js';

/** The kit's refusals, under War Machines' error codes. */
const CODES: Record<RestoreRefused['code'], string> = {
  MANIFEST_MISSING: 'BACKUP_MANIFEST_MISSING',
  FORMAT_MISMATCH: 'BACKUP_INVALID',
  DECRYPT_FAILED: 'BACKUP_DECRYPT_FAILED',
  PASSPHRASE_REQUIRED: 'PASSPHRASE_REQUIRED',
  CHECKSUM_MISMATCH: 'BACKUP_CHECKSUM_MISMATCH',
  NEWER_BACKUP: 'BACKUP_NEWER',
  TARGET_NOT_EMPTY: 'TARGET_NOT_EMPTY',
  CONFIRMATION_MISMATCH: 'CONFIRMATION_REQUIRED',
};

async function kitRestore(o: RestoreOptions): Promise<RestoreReport> {
  try {
    return await restoreBackup(o);
  } catch (e) {
    if (e instanceof RestoreRefused) refuse(CODES[e.code], e.message);
    throw e;
  }
}

export async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  const json = args.flags.json === true;
  const log = (m: string) => console.error(m);
  let db: D1 | null = null;
  try {
    if (args.flags.help === true) {
      console.log('Usage: npm run restore -- --file <backup.sql|backup.wmbak> [--env local|remote] [--force-overwrite] [--confirm <dbname>] [--dry-run]');
      return EXIT.OK;
    }
    const fileArg = typeof args.flags.file === 'string' ? args.flags.file : args._[0];
    if (!fileArg) usage('--file <backup> is required');
    const file = resolve(fileArg);
    if (!existsSync(file)) usage(`Backup file not found: ${file}`);

    const resolved = resolveTarget(args);
    db = resolved.db;
    const { target } = resolved;
    log(targetLine(target));
    let passphrase: string | undefined;
    const options: RestoreOptions = {
      product: backupProduct(),
      file,
      configPath: target.config,
      binding: 'DB',
      remote: target.env === 'remote',
      ...(db.persistTo ? { persistTo: join(db.persistTo, 'v3') } : {}),
      migrationsDir: MIGRATIONS_DIR,
      passphrase: async () => (passphrase ??= process.env.WM_BACKUP_PASSPHRASE || (await askHidden('Backup passphrase: '))),
      preBackupDir: typeof args.flags['backup-dir'] === 'string' ? args.flags['backup-dir'] : 'backups',
      database: target.databaseName,
    };

    // 1–3. Verify the backup and classify the target, changing nothing.
    const check = await kitRestore({ ...options, dryRun: true });
    const m = check.manifest;
    log(`✔ Backup checksum verified (created ${m.createdAt} from ${m.environment} ${m.database}).`);
    const counts = Object.entries(check.targetCounts).map(([k, v]) => `${k}=${v}`);
    log(
      `Target database "${target.databaseName}" classified as ${check.targetClass}${counts.length && check.targetClass !== 'empty' ? ` (${counts.join(' ')})` : ''}.`,
    );
    if (args.flags['dry-run'] === true) {
      log('Dry run: nothing changed.');
      return EXIT.OK;
    }
    if (check.targetClass === 'has-data') {
      if (args.flags['force-overwrite'] !== true)
        refuse(
          'TARGET_NOT_EMPTY',
          `"${target.databaseName}" already contains players, games or QSOs. Re-run with --force-overwrite to replace ALL of its data (a pre-restore backup is taken first).`,
        );
      await confirmTyped(args, target.databaseName, `ALL data in "${target.databaseName}" (${target.env}) will be replaced by the backup.`);
    } else if (target.env === 'remote') {
      await confirmTyped(args, target.databaseName, `Restore into remote database "${target.databaseName}".`);
    }

    // Safety net: the Time Travel bookmark (remote); the kit takes the pre-restore backup.
    if (target.env === 'remote') {
      const tt = await wrangler(['d1', 'time-travel', 'info', 'DB', '-c', target.config, '--json'], { allowFailure: true });
      log(
        tt.code === 0
          ? `Time Travel bookmark before restore (undo handle): ${tt.stdout.trim().slice(0, 300)}`
          : 'Could not read the Time Travel bookmark; continuing with the pre-restore backup only.',
      );
    }

    // 4–6. Replace, migrate and verify. The kit opens its own binding; ours is closed meanwhile.
    await db.close();
    log('• Replacing database contents…');
    const report = await kitRestore({ ...options, forceOverwrite: check.targetClass === 'has-data', confirmName: target.databaseName });
    if (report.preRestoreFile) log(`✔ Pre-restore backup: ${report.preRestoreFile}`);
    const migOk = report.migrations.ok;
    if (report.ok) {
      await db.exec([
        sql`INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (${Math.floor(Date.now() / 1000)}, 'organiser', 'restore.completed', NULL, ${JSON.stringify({ sourceFile: m.file, sourceCreatedAt: m.createdAt, targetClass: check.targetClass })})`,
      ]);
    }
    if (json) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(report.ok ? '✔ Restore completed and verified.' : '✖ Restore finished but verification FAILED.');
      for (const r of report.rowCounts) console.log(`  ${r.ok ? '✔' : '✖'} ${r.table.padEnd(24)} expected ${r.expected}  actual ${r.actual}`);
      console.log(`  ${migOk ? '✔' : '✖'} migrations ${report.migrations.actual.join(', ') || '(none)'}`);
      if (report.failed) console.log(`  ${report.failed.step} failed: ${report.failed.message}\n  ${report.failed.advice}`);
      else if (!report.ok && report.preRestoreFile) console.log(`  Previous data is in the pre-restore backup: ${report.preRestoreFile}`);
      console.log('Next: run `npm run deploy` (remote) or `npm run dev` (local).');
    }
    return report.ok ? EXIT.OK : EXIT.DIFFERENCES;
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
