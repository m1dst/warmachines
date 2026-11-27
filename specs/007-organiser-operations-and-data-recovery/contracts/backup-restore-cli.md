# Contract: `npm run backup` and `npm run restore`

## `npm run backup -- [options]`

| Option | Default | Meaning |
|---|---|---|
| `--env local\|remote` | `local` | source environment |
| `--persist-to <dir>` | — | local source state dir |
| `--encrypt` | off | produce `.wmbak`; passphrase from `WM_BACKUP_PASSPHRASE` or TTY prompt (twice, ≥ 12 chars); non-TTY without env var → exit 2 |
| `--out-dir <dir>` | `backups/` | destination; if inside the repository it MUST be gitignored (checked with `git check-ignore`), else exit 2 |
| `--suffix <text>` | — | appended to base name (`prerestore` reserved for restore) |
| `--json` | off | print manifest JSON on stdout |

Behaviour: `wrangler d1 export <db> --output <tmp>.sql (--remote|--local)` → count rows → (encrypt) →
write file + `<base>.manifest.json` → print path, size, sha256, row counts. Plaintext prints
`WARNING: this backup is NOT encrypted and contains personal data and credential verifiers. Store it securely or re-run with --encrypt.`
Exit: 0 ok, 2 usage, 4 Wrangler/D1 failure. Never prints the passphrase.

## `npm run backup -- --verify <file>`

Checks manifest presence, `sha256`, container header and (if encrypted, with passphrase) GCM tag and
row counts of the decrypted dump vs manifest. Exit 0 valid, 1 invalid. Does not contact D1.

## `npm run restore -- <file> [options]`

| Option | Default | Meaning |
|---|---|---|
| `--env local\|remote` | `local` | target environment |
| `--database <name>` | from target config | target D1 database name (must exist; create with `npm run setup` or `wrangler d1 create`) |
| `--persist-to <dir>` | — | local target state dir |
| `--confirm <db-name>` | — | non-interactive typed confirmation of target |
| `--force-overwrite` | off | allow `has-data` targets |
| `--confirm-overwrite "OVERWRITE <db-name>"` | — | non-interactive second confirmation |
| `--skip-prerestore-backup` | off | **not allowed** for `has-data` targets (exit 3); allowed only for `schema-only` |
| `--dry-run` | off | validate file and classify target, change nothing |
| `--json` | off | machine output |

Sequence (each step aborts on failure, nothing changed before step 6):
1. Load manifest; verify `sha256` → `BACKUP_CHECKSUM_MISMATCH` (exit 3).
2. Decrypt if `.wmbak` → `BACKUP_DECRYPT_FAILED` (exit 3).
3. Classify target (data-model §4); print class and row counts.
4. Confirmations per class (exit 3 if missing/mismatched).
5. Remote: record Time Travel bookmark (`wrangler d1 time-travel info`), print it.
6. Non-empty: pre-restore backup (`--suffix prerestore`, encrypted if the source backup was encrypted, same passphrase).
7. Drop user tables (schema-only/has-data), then `wrangler d1 execute --file <dump>`.
8. Insert audit `restore.completed {sourceFile, sourceCreatedAt, class}`.
9. Verify: `COUNT(*)` per manifest table (excluding `audit_log`, expected +1); mismatch → exit 1 printing bookmark and pre-restore backup path.
10. Report pending migrations (`wrangler d1 migrations list`) and advise `npm run deploy`.

## `npm run restore -- --point-in-time <ISO-8601> [--env remote] [--confirm <db-name>]`

Remote only (local → exit 2). Refuses `t` in the future or older than 7 days (exit 3,
`PITR_OUT_OF_WINDOW`). Prints current bookmark (undo handle), target bookmark, requires typed
database name, runs `wrangler d1 time-travel restore <db> --timestamp <t>`, prints result. Audit
event `restore.point_in_time {timestamp, previousBookmark}` is written after restore.
