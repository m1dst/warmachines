/** Cloudflare account operations through Wrangler (whoami, D1 lookup/create, secrets, deploy). */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseJsonOutput, wrangler } from './wrangler.js';

export interface WhoAmI {
  loggedIn: boolean;
  email?: string;
  accounts: { id: string; name: string }[];
  authType?: string;
  /** Wrangler's own message when the check failed (never contains the token). */
  error?: string;
}

export async function whoami(): Promise<WhoAmI> {
  const res = await wrangler(['whoami', '--json'], { allowFailure: true });
  const error = (res.stderr || res.stdout).trim().slice(-600) || undefined;
  if (res.code !== 0) return { loggedIn: false, accounts: [], error };
  try {
    const j = parseJsonOutput<{ loggedIn?: boolean; email?: string; accounts?: { id: string; name: string }[]; authType?: string }>(res.stdout);
    return { loggedIn: j.loggedIn !== false, email: j.email, accounts: j.accounts ?? [], authType: j.authType };
  } catch {
    return { loggedIn: false, accounts: [], error };
  }
}

export interface D1Info {
  uuid: string;
  name: string;
}

export async function listD1(env: Record<string, string | undefined> = {}): Promise<D1Info[]> {
  const res = await wrangler(['d1', 'list', '--json'], { env });
  return parseJsonOutput<D1Info[]>(res.stdout);
}

export async function findD1(name: string, env: Record<string, string | undefined> = {}): Promise<D1Info | null> {
  return (await listD1(env)).find((d) => d.name === name) ?? null;
}

/** Creates the database only if it does not exist (never deletes or replaces). */
export async function ensureD1(name: string, env: Record<string, string | undefined> = {}): Promise<{ db: D1Info; created: boolean }> {
  const existing = await findD1(name, env);
  if (existing) return { db: existing, created: false };
  await wrangler(['d1', 'create', name], { env });
  const created = await findD1(name, env);
  if (!created) throw new Error(`D1 database ${name} was created but could not be found afterwards`);
  return { db: created, created: true };
}

/** Secret names on the Worker, or null if the Worker does not exist yet. */
export async function secretNames(config: string, env: Record<string, string | undefined> = {}): Promise<string[] | null> {
  const res = await wrangler(['secret', 'list', '-c', config, '--format', 'json'], { allowFailure: true, env });
  if (res.code !== 0) return null;
  try {
    return parseJsonOutput<{ name: string }[]>(res.stdout).map((s) => s.name);
  } catch {
    return null;
  }
}

export function parseWorkersDevUrl(output: string): string | null {
  const m = /https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.workers\.dev/i.exec(output);
  return m ? m[0] : null;
}

/**
 * Deploys the Worker + assets. Secrets (e.g. a newly generated IP_HASH_SALT) are uploaded with
 * the version through a temporary 0600 file that is deleted immediately; values are never logged.
 */
export async function deployWorker(opts: {
  config: string;
  secrets?: Record<string, string>;
  message?: string;
  env?: Record<string, string | undefined>;
}): Promise<{ url: string | null; output: string }> {
  const args = ['deploy', '-c', opts.config];
  if (opts.message) args.push('--message', opts.message.slice(0, 100));
  let dir: string | null = null;
  try {
    if (opts.secrets && Object.keys(opts.secrets).length) {
      dir = mkdtempSync(join(tmpdir(), 'wm-secrets-'));
      const file = join(dir, 'secrets.json');
      writeFileSync(file, JSON.stringify(opts.secrets), { mode: 0o600 });
      args.push('--secrets-file', file);
    }
    const res = await wrangler(args, { env: opts.env });
    const output = res.stdout + res.stderr;
    return { url: parseWorkersDevUrl(output), output };
  } catch (e) {
    const msg = (e as Error).message;
    if (/workers\.dev subdomain|register a workers\.dev/i.test(msg)) {
      throw new Error(
        'Your Cloudflare account has no workers.dev subdomain yet. Open https://dash.cloudflare.com → Workers & Pages once to choose one (free), then re-run this command.',
        { cause: e },
      );
    }
    throw e;
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}
