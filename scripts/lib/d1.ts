/**
 * D1 access for organiser tooling via `wrangler d1 execute` (local Miniflare state or the
 * club's remote database). Wrangler's CLI has no bound parameters, so every value is rendered
 * through `sql` / `lit`, which only emit validated literals — never raw user input.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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
  /** Local only: alternative Miniflare state directory (`--persist-to`), used by isolated tests. */
  persistTo?: string;
}

/** Minimal JSONC reader for the generated Wrangler configs (full-line comments only). */
export function readWranglerConfig(path: string): {
  name?: string;
  vars?: Record<string, string>;
  d1_databases?: { binding: string; database_name: string; database_id: string; migrations_dir?: string }[];
} {
  const text = readFileSync(path, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  return JSON.parse(text) as ReturnType<typeof readWranglerConfig>;
}

export interface ExecMeta {
  changes: number;
}

export class D1 {
  readonly target: Target;
  readonly config: string;
  readonly persistTo: string | undefined;
  constructor(opts: D1Options) {
    this.target = opts.target;
    this.config = opts.config ?? (opts.target === 'local' ? (ensureDevConfig(), DEV_CONFIG) : PROD_CONFIG);
    this.persistTo = opts.target === 'local' && opts.persistTo ? resolve(opts.persistTo) : undefined;
  }

  /** Wrangler calls are serialised: concurrent local processes would hit SQLITE_BUSY. */
  private chain: Promise<unknown> = Promise.resolve();
  private wr(args: string[], opts?: Parameters<typeof wrangler>[1]): ReturnType<typeof wrangler> {
    const next = this.chain.then(() => wrangler(args, opts));
    this.chain = next.catch(() => undefined);
    return next;
  }

  private where(): string[] {
    return [this.target === 'local' ? '--local' : '--remote', ...(this.persistTo ? ['--persist-to', this.persistTo] : [])];
  }

  private base(): string[] {
    return ['d1', 'execute', 'DB', '-c', this.config, ...this.where(), '--yes'];
  }

  /** Database name from the Wrangler config (shown before destructive operations). */
  databaseName(): string {
    return readWranglerConfig(this.config).d1_databases?.[0]?.database_name ?? 'DB';
  }

  /** Runs one statement and returns its change count. */
  async run(statement: string): Promise<ExecMeta> {
    const res = await this.wr([...this.base(), '--json', '--command', statement]);
    const out = parseJsonOutput<{ meta?: { changes?: number } }[]>(res.stdout);
    return { changes: out.reduce((a, r) => a + (r.meta?.changes ?? 0), 0) };
  }

  /** Executes a SQL file as-is (used by restore). */
  async executeFile(file: string): Promise<void> {
    await this.wr([...this.base(), '--file', resolve(file)]);
  }

  /**
   * Exports the database to a SQL file with `wrangler d1 export`. Wrangler's local export has
   * no `--persist-to`, so for an alternative state directory a throwaway config is placed in a
   * temp directory whose `.wrangler/state` is a junction/symlink to that directory.
   */
  async exportTo(output: string): Promise<void> {
    const out = resolve(output);
    if (this.target === 'remote') {
      await this.wr(['d1', 'export', 'DB', '-c', this.config, '--remote', '--output', out, '-y']);
      return;
    }
    if (!this.persistTo) {
      await this.wr(['d1', 'export', 'DB', '-c', this.config, '--local', '--output', out]);
      return;
    }
    const dir = mkdtempSync(join(tmpdir(), 'wm-export-'));
    const link = join(dir, '.wrangler', 'state');
    try {
      const cfg = readWranglerConfig(this.config);
      const db = cfg.d1_databases?.[0];
      if (!db) throw new Error(`No D1 database configured in ${this.config}`);
      writeFileSync(
        join(dir, 'wrangler.jsonc'),
        JSON.stringify({
          name: cfg.name ?? 'war-machines-export',
          compatibility_date: '2026-11-20',
          d1_databases: [{ binding: 'DB', database_name: db.database_name, database_id: db.database_id }],
        }),
      );
      mkdirSync(join(dir, '.wrangler'), { recursive: true });
      symlinkSync(this.persistTo, link, 'junction');
      await this.wr(['d1', 'export', 'DB', '-c', join(dir, 'wrangler.jsonc'), '--local', '--output', out]);
    } finally {
      try {
        unlinkSync(link);
      } catch {
        /* not created */
      }
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /** Runs a read query and returns rows. */
  async query<T = Record<string, unknown>>(statement: string): Promise<T[]> {
    const res = await this.wr([...this.base(), '--json', '--command', statement]);
    const out = parseJsonOutput<{ results: T[]; success: boolean }[]>(res.stdout);
    return out.flatMap((r) => r.results ?? []);
  }

  /** Runs several read statements in one Wrangler call; returns one row array per statement. */
  async queryMany(statements: string[]): Promise<Record<string, unknown>[][]> {
    if (statements.length === 0) return [];
    const res = await this.wr([...this.base(), '--json', '--command', statements.map((s) => s.trim().replace(/;?$/, ';')).join(' ')]);
    const out = parseJsonOutput<{ results: Record<string, unknown>[] }[]>(res.stdout);
    if (out.length !== statements.length) throw new Error(`Expected ${statements.length} result sets from Wrangler, got ${out.length}`);
    return out.map((r) => r.results ?? []);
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
      await this.wr([...this.base(), '--file', file]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  async applyMigrations(): Promise<string> {
    const res = await this.wr(['d1', 'migrations', 'apply', 'DB', '-c', this.config, ...this.where()], {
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
