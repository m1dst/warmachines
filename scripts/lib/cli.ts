/**
 * Shared plumbing for the organiser CLIs (admin, backup, restore): typed errors with stable
 * exit codes, target resolution, confirmations and prompts. Nothing here logs secrets.
 */
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import type { ParsedArgs } from './args.js';
import { D1, readWranglerConfig, type Target } from './d1.js';
import { PROD_CONFIG, readManifest } from './manifest.js';

/** Exit codes (contracts/admin-cli.md): 1 verification differences, 2 usage, 3 refused, 4 Wrangler/D1. */
export const EXIT = { OK: 0, DIFFERENCES: 1, USAGE: 2, REFUSED: 3, WRANGLER: 4 } as const;

export class CliError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly exitCode: number = EXIT.USAGE,
  ) {
    super(message);
    this.name = 'CliError';
  }
}

export function usage(message: string): never {
  throw new CliError('INVALID_ARGUMENT', message, EXIT.USAGE);
}

export function refuse(code: string, message: string): never {
  throw new CliError(code, message, EXIT.REFUSED);
}

/** Maps any thrown value to an exit code and printable message. */
export function describeError(e: unknown): { code: string; message: string; exitCode: number } {
  if (e instanceof CliError) return { code: e.code, message: e.message, exitCode: e.exitCode };
  // Worked All 018: another product's installation record or database; nothing was changed.
  if (e instanceof Error && e.name === 'InstallationRefused') return { code: 'OTHER_PRODUCT', message: e.message, exitCode: EXIT.REFUSED };
  const message = e instanceof Error ? e.message : String(e);
  // radio-kit's Cloudflare helpers say "<step> failed (wrangler exit N)" (spec 011-adopt-radio-kit).
  if (/wrangler .* failed|\(wrangler exit \d+\)|^(?:Creating D1 database|Setting secret) .* failed/.test(message)) {
    const notAuth = /not authenticated|login|CLOUDFLARE_API_TOKEN/i.test(message);
    return { code: notAuth ? 'NOT_AUTHENTICATED' : 'WRANGLER_FAILED', message, exitCode: EXIT.WRANGLER };
  }
  return { code: 'INTERNAL', message, exitCode: EXIT.WRANGLER };
}

export interface TargetInfo {
  env: Target;
  config: string;
  databaseName: string;
  installationId: string | null;
  persistTo: string | null;
}

/** Resolves `--env local|remote` (+ `--local`/`--remote`, `--persist-to`, `--config`) to a D1 handle. */
export function resolveTarget(args: ParsedArgs): { db: D1; target: TargetInfo } {
  const f = args.flags;
  const envFlag = typeof f.env === 'string' ? f.env : f.remote === true ? 'remote' : 'local';
  if (envFlag !== 'local' && envFlag !== 'remote') usage('--env must be "local" or "remote"');
  const env: Target = envFlag;
  const persistTo = typeof f['persist-to'] === 'string' ? f['persist-to'] : undefined;
  if (persistTo && env === 'remote') usage('--persist-to is only valid with --env local');
  const config = typeof f.config === 'string' ? f.config : undefined;
  if (env === 'remote' && !config && !existsSync(PROD_CONFIG)) {
    usage('No wrangler.jsonc found for the remote environment. Run `npm run setup` first.');
  }
  const db = new D1({ target: env, ...(config ? { config } : {}), ...(persistTo ? { persistTo } : {}) });
  let installationId: string | null = null;
  try {
    installationId = readWranglerConfig(db.config).vars?.INSTALLATION_ID ?? null;
  } catch {
    /* unreadable config is reported by wrangler later */
  }
  if (env === 'remote') installationId = readManifest()?.installationId ?? installationId;
  return { db, target: { env, config: db.config, databaseName: db.databaseName(), installationId, persistTo: db.persistTo ?? null } };
}

export function targetLine(t: TargetInfo): string {
  return `Target: ${t.installationId ?? 'unknown-installation'} / ${t.databaseName} / ${t.env}${t.persistTo ? ` (state: ${t.persistTo})` : ''}`;
}

/** Reads one line from the terminal. Refuses when stdin is not interactive. */
export async function ask(question: string): Promise<string> {
  if (!process.stdin.isTTY)
    throw new CliError('CONFIRMATION_REQUIRED', `${question.trim()} — no interactive terminal; pass the value with a flag instead.`, EXIT.REFUSED);
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await new Promise<string>((res) => rl.question(question, res));
  } finally {
    rl.close();
  }
}

/** Reads a line without echoing it (passphrases). */
export async function askHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY)
    throw new CliError('PASSPHRASE_REQUIRED', 'No interactive terminal for the passphrase prompt; set WM_BACKUP_PASSPHRASE.', EXIT.USAGE);
  process.stderr.write(question);
  const muted = new Writable({ write: (_c, _e, cb) => cb() });
  const rl = createInterface({ input: process.stdin, output: muted, terminal: true });
  try {
    return await new Promise<string>((res) => rl.question('', res));
  } finally {
    rl.close();
    process.stderr.write('\n');
  }
}

/**
 * Typed confirmation for destructive operations: `--confirm <expected>` or typing the value
 * interactively. `--yes` alone never satisfies it.
 */
export async function confirmTyped(args: ParsedArgs, expected: string, what: string): Promise<void> {
  const given = args.flags.confirm;
  if (typeof given === 'string') {
    if (given !== expected) refuse('CONFIRMATION_REQUIRED', `--confirm "${given}" does not match "${expected}".`);
    return;
  }
  const typed = (await ask(`${what}\nType "${expected}" to confirm: `)).trim();
  if (typed !== expected) refuse('CONFIRMATION_REQUIRED', 'Confirmation did not match; nothing was changed.');
}

/** Yes/no confirmation for non-destructive prompts; `--yes` accepts. */
export async function confirmYes(args: ParsedArgs, question: string): Promise<void> {
  if (args.flags.yes === true) return;
  const a = (await ask(`${question} [y/N] `)).trim().toLowerCase();
  if (a !== 'y' && a !== 'yes') refuse('CONFIRMATION_REQUIRED', 'Cancelled; nothing was changed.');
}

/** True when the module at `metaUrl` is the process entry point (so imports don't auto-run). */
export function isMain(metaUrl: string): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  const a = pathToFileURL(entry).href;
  return process.platform === 'win32' ? a.toLowerCase() === metaUrl.toLowerCase() : a === metaUrl;
}

export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export function iso(s: number | null | undefined): string {
  return s === null || s === undefined ? '—' : new Date(s * 1000).toISOString().replace('.000Z', 'Z');
}

/** Renders rows as a fixed-width text table. */
export function table(rows: Record<string, unknown>[], columns?: string[]): string {
  if (rows.length === 0) return '(none)';
  const cols = columns ?? Object.keys(rows[0]!);
  const cell = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const widths = cols.map((c) => Math.max(c.length, ...rows.map((r) => cell(r[c]).length)));
  const line = (vals: string[]) =>
    vals
      .map((v, i) => v.padEnd(widths[i]!))
      .join('  ')
      .trimEnd();
  return [line(cols), line(widths.map((w) => '-'.repeat(w))), ...rows.map((r) => line(cols.map((c) => cell(r[c]))))].join('\n');
}
