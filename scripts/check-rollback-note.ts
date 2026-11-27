/**
 * npm run check:rollback-note -- --base <sha> — spec 008 FR-826: a pull request that changes
 * migrations, infrastructure scripts, the Wrangler template or workflows MUST describe how to roll
 * back in a non-empty `## Rollback` section of its description (read from the PR_BODY env var).
 * See docs/CI_SETUP.md#rollback-policy. Exit: 0 ok or not required, 1 missing/empty or bad input.
 */
import { parseArgs, str } from './lib/args.js';
import { isMain } from './lib/cli.js';
import { changedFiles, resolveBase } from './lib/git.js';

export const INFRA_PATHS = [/^migrations\//, /^scripts\//, /^wrangler\.jsonc\.example$/, /^\.github\//];

export function isInfraPath(path: string): boolean {
  return INFRA_PATHS.some((r) => r.test(path));
}

/**
 * Text of the `## Rollback` section (up to the next level-1/2 heading), with HTML comments and
 * whitespace removed, or null if there is no such heading.
 */
export function rollbackSection(body: string): string | null {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((l) => /^##\s+Rollback\b/i.test(l.trim()));
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^#{1,2}\s/.test(l.trim()));
  return (end < 0 ? rest : rest.slice(0, end))
    .join('\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
}

/** Problem message, or null when the change set and PR body satisfy the rollback-note rule. */
export function rollbackNoteProblem(changed: string[], body: string): string | null {
  const infra = changed.filter(isInfraPath);
  if (!infra.length) return null;
  const section = rollbackSection(body);
  const list = infra.slice(0, 10).join(', ') + (infra.length > 10 ? `, … (${infra.length} files)` : '');
  if (section === null) return `This PR changes infrastructure (${list}) but its description has no "## Rollback" section.`;
  if (!section) return `This PR changes infrastructure (${list}) but its "## Rollback" section is empty.`;
  return null;
}

export function main(argv: string[], env: NodeJS.ProcessEnv = process.env, cwd?: string): number {
  const args = parseArgs(argv);
  const baseArg = str(args, 'base') ?? env.ROLLBACK_BASE;
  const base = resolveBase(baseArg, cwd);
  if (!base) {
    console.error(`✗ Cannot resolve base revision ${baseArg ?? '(none given; pass --base <sha>)'}; fetch full history (fetch-depth: 0).`);
    return 1;
  }
  const changed = changedFiles(base, cwd).flatMap((c) => (c.from ? [c.from, c.path] : [c.path]));
  const problem = rollbackNoteProblem(changed, env.PR_BODY ?? '');
  if (problem) {
    console.error(`✗ ${problem}`);
    console.error('  Describe a forward fix or the bookmark restore to use — see docs/CI_SETUP.md#rollback-policy.');
    return 1;
  }
  const n = changed.filter(isInfraPath).length;
  console.log(n ? `✓ Rollback section present for ${n} infrastructure change(s)` : '✓ No infrastructure changes; rollback note not required');
  return 0;
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
