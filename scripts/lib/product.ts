/**
 * What radio-kit's organiser tools need to know about War Machines (spec 011-adopt-radio-kit):
 * its backup format (D3, D13: the kit's layout with War Machines' magic and extension) and where
 * its migrations live.
 */
import type { BackupProduct } from '@sdarc/radio-kit/ops';
import { packageVersion } from './manifest.js';

export const MIGRATIONS_DIR = 'migrations';
/** War Machines' first migration: a database that starts with another holds another product's data (Worked All 018). */
export const FIRST_MIGRATION = '0001_initial.sql';

export function backupProduct(): BackupProduct {
  return {
    name: 'war-machines',
    format: 'war-machines-backup/2',
    version: packageVersion(),
    fileStem: 'wm',
    // A database holding rows in any of these is "not empty" for restore.
    keyTables: ['players', 'games', 'qsos'],
    // Six characters (the kit's layout). Old `WMBAK1\n` files are refused as not War Machines backups.
    magic: 'WMBAK2',
    encryptedExtension: 'wmbak',
  };
}
