/**
 * D1 access for organiser tooling via `wrangler d1 execute` (local Miniflare state or the
 * club's remote database). Wrangler's CLI has no bound parameters, so every value is rendered
 * through `sql` / `lit`, which only emit validated literals — never raw user input.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEV_CONFIG, PROD_CONFIG, ensureDevConfig } from './manifest.js';
import { parseJsonOutput, wrangler } from './wrangler.js';

export type Target = 'local' | 'remote';

export class SqlLiteral {
  constructor(readonly text: string) {}
}

/** Renders a value as a safe SQL literal. */
export function lit(v: unknown): string {
  if (v instanceof SqlLiteral) return v.text;
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error('Non-finite number in SQL');
    return String(v);
  }
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'string') {
    if (v.includes('\u0000')) throw new Error('NUL byte in SQL string');
    return `'${v.replace(/'/g, "''")}'`;
  }
  return lit(JSON.stringify(v));
}

/** Tagged template producing SQL with every interpolation rendered by `lit`. */
export function sql(strings: TemplateStringsArray, ...values: unknown[]): string {
  return strings.reduce((acc, s, i) => acc + s + (i < values.length ? lit(values[i]) : ''), '');
}

export interface D1Options {
  target: Target;
  /** Override the Wrangler config path (defaults: local → wrangler.dev.jsonc, remote → wrangler.jsonc). */
  config?: string;
}

export class D1 {
  readonly target: Target;
  readonly config: string;
  constructor(opts: D1Options) {
    this.target = opts.target;
    this.config = opts.config ?? (opts.target === 'local' ? (ensureDevConfig(), DEV_CONFIG) : PROD_CONFIG);
  }

  private base(): string[] {
    return ['d1', 'execute', 'DB', '-c', this.config, this.target === 'local' ? '--local' : '--remote', '--yes'];
  }

  /** Runs a read query and returns rows. */
  async query<T = Record<string, unknown>>(statement: string): Promise<T[]> {
    const res = await wrangler([...this.base(), '--json', '--command', statement]);
    const out = parseJsonOutput<{ results: T[]; success: boolean }[]>(res.stdout);
    return out.flatMap((r) => r.results ?? []);
  }

  async first<T = Record<string, unknown>>(statement: string): Promise<T | null> {
    return (await this.query<T>(statement))[0] ?? null;
  }

  /**
   * Executes statements atomically as one SQL file (D1 runs an uploaded file as a single
   * transaction on remote; locally the statements are wrapped explicitly).
   */
  async exec(statements: string[]): Promise<void> {
    if (statements.length === 0) return;
    const dir = mkdtempSync(join(tmpdir(), 'wm-sql-'));
    const file = join(dir, 'batch.sql');
    try {
      const body = statements.map((s) => s.trim().replace(/;?$/, ';')).join('\n');
      writeFileSync(file, body + '\n');
      await wrangler([...this.base(), '--file', file]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  async applyMigrations(): Promise<string> {
    const res = await wrangler(['d1', 'migrations', 'apply', 'DB', '-c', this.config, this.target === 'local' ? '--local' : '--remote'], {
      env: { CI: 'true' },
    });
    return res.stdout;
  }
}

export function targetFrom(flags: Record<string, string | boolean>): Target {
  const env = flags.env ?? flags.target;
  if (env === 'remote' || env === 'production' || flags.remote === true) return 'remote';
  return 'local';
}
