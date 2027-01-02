/**
 * D1 access for organiser tooling (spec 011-adopt-radio-kit): a real D1 binding opened with
 * radio-kit's `openD1` (Wrangler's platform proxy), on the local Miniflare state or the club's
 * remote database. Statements are built with the `sql` tag, which binds every interpolated value
 * as a parameter: values are never rendered into SQL text.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { databaseOwnerProblem, InstallationRefused, openD1, type OpenD1Result } from '@sdarc/radio-kit/ops';
import { DEV_CONFIG, PROD_CONFIG, ensureDevConfig } from './manifest.js';
import { FIRST_MIGRATION } from './product.js';
import { wrangler } from './wrangler.js';

export type Target = 'local' | 'remote';

/** Trusted SQL text (a keyword or identifier chosen by the code, never user input), inlined as is. */
export class SqlLiteral {
  constructor(readonly text: string) {}
}

/** A statement with its bound parameters. Using it as text is a bug, so that throws. */
export class Statement {
  constructor(
    readonly text: string,
    readonly params: unknown[],
  ) {}
  toString(): string {
    throw new Error('A bound SQL statement was used as text. Pass it to a D1 method, or compose it inside sql`…`.');
  }
}

/** A value as D1 binds it: numbers, text and NULL; booleans as 1/0; anything else as JSON text. */
export function bindValue(v: unknown): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error('Non-finite number in SQL');
    return v;
  }
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') {
    if (v.includes('\u0000')) throw new Error('NUL byte in SQL string');
    return v;
  }
  return JSON.stringify(v);
}

/**
 * Tagged template building a bound statement. Each value becomes a `?` parameter, except:
 * a `SqlLiteral` is inlined; a nested `Statement` is inlined with its parameters; an array
 * becomes `SELECT value FROM json_each(?)` (for `IN (${ids})`), one parameter however long.
 */
export function sql(strings: TemplateStringsArray, ...values: unknown[]): Statement {
  let text = '';
  const params: unknown[] = [];
  strings.forEach((s, i) => {
    text += s;
    if (i >= values.length) return;
    const v = values[i];
    if (v instanceof SqlLiteral) text += v.text;
    else if (v instanceof Statement) {
      text += v.text;
      params.push(...v.params);
    } else if (Array.isArray(v)) {
      text += 'SELECT value FROM json_each(?)';
      params.push(JSON.stringify(v.map(bindValue)));
    } else {
      text += '?';
      params.push(bindValue(v));
    }
  });
  return new Statement(text, params);
}

/** A statement given as plain text (no values) or built with `sql`. */
export type Sql = string | Statement;

export interface D1Options {
  target: Target;
  /** Override the Wrangler config path (defaults: local → wrangler.dev.jsonc, remote → wrangler.jsonc). */
  config?: string;
  /** Local only: alternative state directory (Wrangler's `--persist-to`), used by isolated tests. */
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
  private conn: Promise<OpenD1Result> | null = null;

  constructor(opts: D1Options) {
    this.target = opts.target;
    this.config = opts.config ?? (opts.target === 'local' ? (ensureDevConfig(), DEV_CONFIG) : PROD_CONFIG);
    this.persistTo = opts.target === 'local' && opts.persistTo ? resolve(opts.persistTo) : undefined;
  }

  /**
   * The D1 binding, opened on first use (Wrangler's `--persist-to X` keeps state in `X/v3`). Public so
   * that commands can call rules shared with the Worker (`apps/worker/src/accounts`, spec 020).
   */
  async binding(): Promise<D1Database> {
    this.conn ??= openD1({
      configPath: this.config,
      binding: 'DB',
      remote: this.target === 'remote',
      ...(this.persistTo ? { persistTo: join(this.persistTo, 'v3') } : {}),
    });
    return (await this.conn).db;
  }

  /** Closes the binding (the local proxy keeps a Miniflare instance running until then). */
  async close(): Promise<void> {
    const c = this.conn;
    this.conn = null;
    if (c) await (await c).dispose();
  }

  private async prepared(s: Sql): Promise<D1PreparedStatement> {
    const db = await this.binding();
    return typeof s === 'string' ? db.prepare(s) : db.prepare(s.text).bind(...s.params);
  }

  /** Database name from the Wrangler config (shown before destructive operations). */
  databaseName(): string {
    return readWranglerConfig(this.config).d1_databases?.[0]?.database_name ?? 'DB';
  }

  /** Runs one statement and returns its change count. */
  async run(statement: Sql): Promise<ExecMeta> {
    const r = await (await this.prepared(statement)).run();
    return { changes: r.meta.changes ?? 0 };
  }

  /** Runs a read query and returns rows. */
  async query<T = Record<string, unknown>>(statement: Sql): Promise<T[]> {
    return (await (await this.prepared(statement)).all<T>()).results;
  }

  /** Runs several read statements; returns one row array per statement. */
  async queryMany(statements: Sql[]): Promise<Record<string, unknown>[][]> {
    if (statements.length === 0) return [];
    const db = await this.binding();
    const results = await db.batch(await Promise.all(statements.map((s) => this.prepared(s))));
    return results.map((r) => (r.results ?? []) as Record<string, unknown>[]);
  }

  async first<T = Record<string, unknown>>(statement: Sql): Promise<T | null> {
    return (await (await this.prepared(statement)).first<T>()) ?? null;
  }

  /** Executes statements atomically (one D1 batch: all or nothing). */
  async exec(statements: Sql[]): Promise<void> {
    if (statements.length === 0) return;
    const db = await this.binding();
    await db.batch(await Promise.all(statements.map((s) => this.prepared(s))));
  }

  /** Null, or why this database holds another product's data (Worked All 018). */
  async ownerProblem(): Promise<string | null> {
    return databaseOwnerProblem(await this.binding(), FIRST_MIGRATION, this.databaseName());
  }

  /**
   * Applies migrations with Wrangler (`d1 migrations apply`), on the same state. Refuses first,
   * changing nothing, when the database holds another product's data (Worked All 018).
   */
  async applyMigrations(): Promise<string> {
    const problem = await this.ownerProblem();
    await this.close();
    if (problem) throw new InstallationRefused(problem);
    const where = [this.target === 'local' ? '--local' : '--remote', ...(this.persistTo ? ['--persist-to', this.persistTo] : [])];
    const res = await wrangler(['d1', 'migrations', 'apply', 'DB', '-c', this.config, ...where], { env: { CI: 'true' } });
    return res.stdout;
  }
}

export function targetFrom(flags: Record<string, string | boolean>): Target {
  const env = flags.env ?? flags.target;
  if (env === 'remote' || env === 'production' || flags.remote === true) return 'remote';
  return 'local';
}
