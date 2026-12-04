/**
 * Runs the project-local Wrangler CLI (never a global one). Captured calls use radio-kit's runner
 * (spec 011-adopt-radio-kit); calls that need the terminal (`wrangler login`, a deploy dry run shown
 * as it happens, `wrangler dev`) stream their output, which the kit's runner doesn't do.
 * Secrets are passed via stdin only and are never echoed.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { wranglerBinPath, wranglerRunner } from '@sdarc/radio-kit/ops';

export { parseJsonOutput } from '@sdarc/radio-kit/ops';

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
  let bin: string | null = null;
  try {
    bin = wranglerBinPath();
  } catch {
    /* not installed */
  }
  if (!bin || !existsSync(bin)) throw new Error('Wrangler is not installed. Run `npm ci` first.');
  return bin;
}

function failure(label: string, args: string[], result: RunResult): Error {
  const err = new Error(`${label} ${args.join(' ')} failed (exit ${result.code}):\n${(result.stderr || result.stdout).trim().slice(-2000)}`);
  (err as Error & { result?: RunResult }).result = result;
  return err;
}

/** Runs a program (no shell), capturing or streaming its output. */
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
      if (result.code !== 0 && !opts.allowFailure)
        reject(
          failure(
            cmd === process.execPath ? 'node' : cmd,
            args.filter((a) => !a.includes('wrangler.js')),
            result,
          ),
        );
      else resolve(result);
    });
  });
}

/** Wrangler: streamed with `inherit`, otherwise through radio-kit's runner. Throws on failure unless `allowFailure`. */
export async function wrangler(args: string[], opts: RunOptions = {}): Promise<RunResult> {
  if (opts.inherit) return run(process.execPath, [wranglerBin(), ...args], opts);
  const result = await wranglerRunner(args, { ...(opts.input !== undefined ? { stdin: opts.input } : {}), ...(opts.env ? { env: opts.env } : {}) });
  if (result.code !== 0 && !opts.allowFailure) throw failure('wrangler', args, result);
  return result;
}
