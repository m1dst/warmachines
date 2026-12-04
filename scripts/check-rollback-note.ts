/**
 * npm run check:rollback-note -- --base <sha> (spec 008 FR-826): a pull request that changes
 * migrations, infrastructure scripts, the Wrangler template or workflows MUST describe how to roll
 * back in a non-empty `## Rollback` section of its description (read from the PR_BODY env var).
 * See docs/CI_SETUP.md#rollback-policy. Exit: 0 ok or not required, 1 missing/empty or bad input.
 */
import { parseArgs, str } from './lib/args.js';
import { isMain } from './lib/cli.js';
import { changedFiles, resolveBase, rollbackNoteProblems } from '@sdarc/radio-kit/ops';

export const INFRA_PATHS = [/^migrations\//, /^scripts\//, /^wrangler\.jsonc\.example$/, /^\.github\//];

export function isInfraPath(path: string): boolean {
  return INFRA_PATHS.some((r) => r.test(path));
}

export { rollbackSection } from '@sdarc/radio-kit/ops';

/** Problem message, or null when the change set and PR body satisfy the rollback-note rule (radio-kit's). */
export function rollbackNoteProblem(changed: string[], body: string): string | null {
  return rollbackNoteProblems({ changed, body, watched: INFRA_PATHS })[0] ?? null;
}

export function main(argv: string[], env: NodeJS.ProcessEnv = process.env, cwd?: string): number {
  const args = parseArgs(argv);
  const baseArg = str(args, 'base') ?? env.ROLLBACK_BASE;
  const base = resolveBase(baseArg, cwd);
  if (!base) {
    console.error(`✗ Cannot resolve base revision ${baseArg ?? '(none given; pass --base <sha>)'}; fetch full history (fetch-depth: 0).`);
    return 1;
  }
  const changed = changedFiles(base, cwd).map((c) => c.path); // renames come as a deletion and an addition
  const problem = rollbackNoteProblem(changed, env.PR_BODY ?? '');
  if (problem) {
    console.error(`✗ ${problem}`);
    console.error('  Describe a forward fix or the bookmark restore to use. See docs/CI_SETUP.md#rollback-policy.');
    return 1;
  }
  const n = changed.filter(isInfraPath).length;
  console.log(n ? `✓ Rollback section present for ${n} infrastructure change(s)` : '✓ No infrastructure changes; rollback note not required');
  return 0;
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
