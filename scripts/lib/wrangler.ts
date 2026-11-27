/**
 * Runs the project-local Wrangler CLI (never a global one) with captured output.
 * Secrets are passed via stdin only and are never echoed.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  input?: string;
  /** Stream output to the terminal (for interactive login/deploy). */
  inherit?: boolean;
  env?: Record<string, string | undefined>;
  allowFailure?: boolean;
}

export function wranglerBin(): string {
  const local = join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  if (!existsSync(local)) throw new Error('Wrangler is not installed. Run `npm ci` first.');
  return local;
}

export function run(cmd: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: [opts.input !== undefined ? 'pipe' : opts.inherit ? 'inherit' : 'ignore', opts.inherit ? 'inherit' : 'pipe', opts.inherit ? 'inherit' : 'pipe'],
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false', ...opts.env },
      shell: false,
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr?.on('data', (d: Buffer) => (stderr += d.toString()));
    if (opts.input !== undefined) {
      child.stdin?.write(opts.input);
      child.stdin?.end();
    }
    child.on('error', reject);
    child.on('close', (code) => {
      const result = { code: code ?? 1, stdout, stderr };
      if (result.code !== 0 && !opts.allowFailure) {
        const err = new Error(
          `${cmd === process.execPath ? 'wrangler' : cmd} ${args.filter((a) => !a.includes('wrangler.js')).join(' ')} failed (exit ${result.code}):\n${(stderr || stdout).trim().slice(-2000)}`,
        );
        (err as Error & { result?: RunResult }).result = result;
        reject(err);
      } else resolve(result);
    });
  });
}

export function wrangler(args: string[], opts: RunOptions = {}): Promise<RunResult> {
  return run(process.execPath, [wranglerBin(), ...args], opts);
}

/** Extracts the first JSON value from mixed Wrangler output. */
export function parseJsonOutput<T>(text: string): T {
  const start = text.search(/[[{]/);
  if (start < 0) throw new Error(`Expected JSON from Wrangler, got: ${text.slice(0, 300)}`);
  return JSON.parse(text.slice(start)) as T;
}
