/**
 * npm run ci:local: runs the same checks as .github/workflows/ci.yml on this machine, in order,
 * and prints a summary table. Reuses the existing node_modules and Playwright browsers.
 *
 * Flags:
 *   --only <jobs>         comma-separated jobs: validate,scripts-tests,e2e,secret-scan,actionlint
 *   --skip-e2e            skip the browser tests
 *   --skip-docker         skip secret-scan and actionlint (they need Docker)
 *   --keep-going          run every step even after a failure
 *   --install             run `npm ci` first (as CI does; slower)
 *   --base <rev>          base for the forward-only migration and rollback-note checks
 *                         (default: merge base with origin/main, if it exists)
 *   --pr-body-file <path> also run the PR-only rollback-note check with this PR description
 *
 * Differences from GitHub: gitleaks scans committed history only (commit before running to
 * include new files); everything runs on this machine's OS, which is how Windows and macOS are
 * checked (GitHub runs Linux only, ADR-0019); the PR-only rollback note check runs only with
 * --pr-body-file. scripts/test/ci-checks.test.ts keeps the step list in sync with ci.yml.
 */
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { bool, parseArgs, str, type ParsedArgs } from './lib/args.js';
import { isMain } from './lib/cli.js';
import { resolveBase } from './lib/git.js';

export const GITLEAKS_IMAGE = 'ghcr.io/gitleaks/gitleaks:v8.30.0@sha256:691af3c7c5a48b16f187ce3446d5f194838f91238f27270ed36eef6359a574d9';
export const ACTIONLINT_IMAGE = 'rhysd/actionlint:1.7.11@sha256:6f03470d0152251d7f07f7c4dc019dbe7024c72cd952f839544c7798843efa8f';
export const JOBS = ['validate', 'scripts-tests', 'e2e', 'secret-scan', 'actionlint'] as const;
export type Job = (typeof JOBS)[number];

export interface Step {
  job: Job;
  /** The command as it appears in a `run:` line of ci.yml (used by the drift test). */
  workflow: string;
  cmd: string;
  args: string[];
  env?: Record<string, string>;
  docker?: boolean;
  /** Returns a reason to skip this step, or null to run it. */
  skip?: () => string | null;
}

interface Context {
  base: string | null;
  prBody: string | null;
}

const npmRun = (job: Job, script: string, extra: string[] = [], env?: Record<string, string>): Step => ({
  job,
  workflow: `npm run ${script}${extra.length ? ' --' : ''}`,
  cmd: 'npm',
  args: ['run', script, ...(extra.length ? ['--', ...extra] : [])],
  env,
});

const docker = (job: Job, workflowImage: string, image: string, args: string[]): Step => ({
  job,
  workflow: workflowImage,
  cmd: 'docker',
  args: ['run', '--rm', '-v', `${process.cwd()}:/repo`, '-w', '/repo', image, ...args],
  docker: true,
});

/** Steps in ci.yml order. Kept in sync with the workflow by scripts/test/ci-checks.test.ts. */
export function steps(ctx: Context): Step[] {
  const baseArgs = ctx.base ? ['--base', ctx.base] : [];
  return [
    npmRun('validate', 'lint'),
    npmRun('validate', 'format:check'),
    npmRun('validate', 'typecheck'),
    npmRun('validate', 'test:unit:core'),
    npmRun('validate', 'test:integration'),
    npmRun('validate', 'build'),
    { ...npmRun('validate', 'migrations:check', baseArgs), workflow: 'npm run migrations:check --' },
    npmRun('validate', 'check:portability'),
    npmRun('validate', 'check:kit-pin', ['--strict']),
    npmRun('validate', 'check:no-duplicates'),
    npmRun('validate', 'traceability'),
    {
      ...npmRun('validate', 'check:rollback-note', baseArgs, { PR_BODY: ctx.prBody ?? '' }),
      workflow: 'npm run check:rollback-note --',
      skip: () => (ctx.prBody === null ? 'PR-only; pass --pr-body-file to run' : ctx.base ? null : 'no base revision (pass --base)'),
    },
    { job: 'validate', workflow: 'npm audit --audit-level=high', cmd: 'npm', args: ['audit', '--audit-level=high'] },
    npmRun('scripts-tests', 'test:scripts'),
    { ...npmRun('scripts-tests', 'dev', ['--setup-only']), workflow: 'npm run dev -- --setup-only' },
    npmRun('e2e', 'test:e2e', [], { CI: '1' }),
    docker('secret-scan', 'ghcr.io/gitleaks/gitleaks', GITLEAKS_IMAGE, [
      'git',
      '--redact',
      '--config',
      '.gitleaks.toml',
      '--exit-code',
      '1',
      '--no-banner',
      '.',
    ]),
    docker('actionlint', 'rhysd/actionlint', ACTIONLINT_IMAGE, []),
  ];
}

function dockerAvailable(): boolean {
  return spawnSync('docker', ['info'], { stdio: 'ignore', shell: process.platform === 'win32' }).status === 0;
}

function defaultBase(): string | null {
  const r = spawnSync('git', ['merge-base', 'origin/main', 'HEAD'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() || null : null;
}

function exec(cmd: string, args: string[], env?: Record<string, string>): Promise<number> {
  return new Promise((resolve) => {
    // npm is a .cmd shim on Windows, so it needs a shell there; all arguments here are fixed or hex SHAs.
    const child = spawn(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env }, shell: process.platform === 'win32' });
    child.on('exit', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
}

function label(s: Step): string {
  return s.cmd === 'docker' ? `${s.job}: ${s.args[6]}` : `${s.job}: ${[s.cmd, ...s.args].join(' ')}`;
}

export async function main(argv: string[]): Promise<number> {
  const args: ParsedArgs = parseArgs(argv);
  const only = str(args, 'only')
    ?.split(',')
    .map((j) => j.trim()) as Job[] | undefined;
  const unknown = only?.filter((j) => !JOBS.includes(j)) ?? [];
  if (unknown.length) {
    console.error(`Unknown job(s): ${unknown.join(', ')}. Jobs: ${JOBS.join(', ')}`);
    return 2;
  }
  const bodyFile = str(args, 'pr-body-file');
  const ctx: Context = {
    base: resolveBase(str(args, 'base') ?? defaultBase() ?? undefined),
    prBody: bodyFile ? readFileSync(bodyFile, 'utf8') : null,
  };
  const keepGoing = bool(args, 'keep-going');
  const hasDocker = !bool(args, 'skip-docker') && dockerAvailable();

  const results: { step: string; status: 'pass' | 'FAIL' | 'skip'; secs: number; note?: string }[] = [];
  if (bool(args, 'install')) {
    const t = Date.now();
    const code = await exec('npm', ['ci']);
    results.push({ step: 'setup: npm ci', status: code === 0 ? 'pass' : 'FAIL', secs: (Date.now() - t) / 1000 });
    if (code !== 0 && !keepGoing) return report(results);
  }

  let failed = results.some((r) => r.status === 'FAIL');
  for (const s of steps(ctx)) {
    const name = label(s);
    let reason = s.skip?.() ?? null;
    if (only && !only.includes(s.job)) reason = 'not selected';
    else if (s.job === 'e2e' && bool(args, 'skip-e2e')) reason = '--skip-e2e';
    else if (s.docker && !hasDocker) reason = bool(args, 'skip-docker') ? '--skip-docker' : 'Docker not available';
    else if (failed && !keepGoing) reason = 'earlier step failed';
    if (reason) {
      results.push({ step: name, status: 'skip', secs: 0, note: reason });
      continue;
    }
    console.log(`\n▶ ${name}`);
    const t = Date.now();
    const code = await exec(s.cmd, s.args, s.env);
    const ok = code === 0;
    results.push({ step: name, status: ok ? 'pass' : 'FAIL', secs: (Date.now() - t) / 1000, note: ok ? undefined : `exit ${code}` });
    if (!ok) failed = true;
  }
  if (!ctx.base) console.warn('\n! No base revision (no origin/main?): forward-only migration check was not applied.');
  return report(results);
}

function report(results: { step: string; status: string; secs: number; note?: string }[]): number {
  const w = Math.max(...results.map((r) => r.step.length), 4);
  console.log(`\n${'Step'.padEnd(w)}  Result  Time    Note`);
  console.log(`${'-'.repeat(w)}  ------  ------  ----`);
  for (const r of results) {
    const icon = r.status === 'pass' ? '✓ pass' : r.status === 'FAIL' ? '✗ FAIL' : '- skip';
    console.log(`${r.step.padEnd(w)}  ${icon}  ${r.secs ? `${r.secs.toFixed(0)}s`.padStart(6) : '      '}  ${r.note ?? ''}`);
  }
  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(failed ? `\n✗ ${failed} step(s) failed` : '\n✓ All run steps passed');
  return failed ? 1 : 0;
}

if (isMain(import.meta.url)) main(process.argv.slice(2)).then((c) => process.exit(c));
