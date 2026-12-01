/**
 * Cross-platform guard (ADR-0019, spec 008 FR-801). Setup, deploy, doctor, dev and the admin CLI
 * must work on Windows, macOS and Linux, but GitHub CI runs Linux only. This test fails on any OS
 * when scripts/ or package.json use the patterns that typically break on Windows:
 *
 * - launching npm/npx/wrangler/vite/tsx/... by name: on Windows these are `.cmd` shims that
 *   `spawn` cannot start without a shell. Run `node <path to the .js entry>` instead
 *   (see scripts/lib/wrangler.ts `wranglerBin()`), with `process.execPath`.
 * - `shell: true`, or `exec`/`execSync` (shell command strings): quoting differs between cmd,
 *   PowerShell and sh, and a shell turns arguments into an injection risk.
 * - hand-built paths from process.cwd()/__dirname with "/" or "\": use `path.join`.
 * - POSIX-only paths such as /tmp or /dev/null: use `os.tmpdir()` or stdio 'ignore'.
 * - `process.platform` checks outside the reviewed places below: each new platform branch is a
 *   sign of a Windows special case and should be looked at deliberately.
 * - npm scripts with `VAR=value cmd`, single quotes or rm/cp/mv/export (sh-only syntax).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPTS_DIR = fileURLToPath(new URL('..', import.meta.url));
const REPO_DIR = join(SCRIPTS_DIR, '..');

/** Programs that are `.cmd` shims on Windows (or Node CLIs that should run via process.execPath). */
const SHIMMED = ['npm', 'npx', 'pnpm', 'yarn', 'node', 'tsx', 'wrangler', 'vite', 'vitest', 'playwright', 'eslint', 'prettier'];

/**
 * Reviewed exceptions, by path relative to scripts/ (forward slashes) and rule. Keep this short;
 * every entry needs a reason.
 */
const ALLOWED: Record<string, { rule: Rule; reason: string }[]> = {
  'ci-local.ts': [
    { rule: 'shimmed-command', reason: 'developer-only runner; its exec() adds a shell on win32 for the npm shim, arguments are fixed or hex SHAs' },
    { rule: 'platform-check', reason: 'enables that shell on win32 only' },
  ],
  'lib/cli.ts': [{ rule: 'platform-check', reason: 'isMain(): file URLs compare case-insensitively on Windows' }],
};

export type Rule = 'shimmed-command' | 'shell-true' | 'shell-string' | 'hand-built-path' | 'posix-path' | 'platform-check';

export interface Issue {
  rule: Rule;
  line: number;
  text: string;
}

const CALL = String.raw`\b(?:spawn|spawnSync|execFile|execFileSync|run|exec)\(\s*`;
const RULES: { rule: Rule; re: RegExp }[] = [
  { rule: 'shimmed-command', re: new RegExp(`${CALL}['"\`](?:${SHIMMED.join('|')})(?:\\.cmd|\\.exe)?['"\`]`) },
  { rule: 'shell-true', re: /\bshell:\s*true\b/ },
  { rule: 'shell-string', re: /import\s*\{[^}]*\b(?:exec|execSync)\b[^}]*\}\s*from\s*['"](?:node:)?child_process['"]/ },
  { rule: 'hand-built-path', re: /(?:process\.cwd\(\)|__dirname)\s*\+\s*['"`][\\/]|\$\{(?:process\.cwd\(\)|__dirname)\}[\\/]/ },
  { rule: 'posix-path', re: /['"`](?:\/tmp\/|\/dev\/null|\/usr\/|\/etc\/|~\/)/ },
  { rule: 'platform-check', re: /\bprocess\.platform\b/ },
];

/** Finds Windows-unsafe patterns in one TypeScript source. Comment-only lines are ignored. */
export function findIssues(source: string): Issue[] {
  const issues: Issue[] = [];
  source.split(/\r?\n/).forEach((text, i) => {
    const t = text.trim();
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
    for (const { rule, re } of RULES) if (re.test(text)) issues.push({ rule, line: i + 1, text: t });
  });
  return issues;
}

/** Finds sh-only syntax in npm scripts (they run under cmd.exe on Windows). */
export function findNpmScriptIssues(scripts: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [name, cmd] of Object.entries(scripts)) {
    if (/(?:^|\s)[A-Z_][A-Z0-9_]*=\S/.test(cmd)) out.push(`${name}: env prefix (VAR=value cmd) is sh-only`);
    if (cmd.includes("'")) out.push(`${name}: single quotes are not quotes in cmd.exe`);
    if (/(?:^|[\s;&|])(?:rm|cp|mv|export|cat|mkdir -p)\s/.test(cmd)) out.push(`${name}: sh-only command`);
  }
  return out;
}

function tsFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.split(sep).includes('test') && !f.split(sep).includes('node_modules'))
    .map((f) => join(dir, f));
}

describe('cross-platform guard: rules', () => {
  it('flags each Windows-unsafe pattern', () => {
    const bad = [
      ["spawn('npx', ['wrangler', 'dev'])", 'shimmed-command'],
      ["execFileSync('wrangler.cmd', [])", 'shimmed-command'],
      ["run('npm', ['ci'])", 'shimmed-command'],
      ['spawn(cmd, args, { shell: true })', 'shell-true'],
      ["import { execSync } from 'node:child_process';", 'shell-string'],
      ["const p = process.cwd() + '/wrangler.jsonc';", 'hand-built-path'],
      ['const p = `${__dirname}\\\\data`;', 'hand-built-path'],
      ["writeFileSync('/tmp/x', '')", 'posix-path'],
      ["if (process.platform === 'darwin') {}", 'platform-check'],
    ] as const;
    for (const [src, rule] of bad)
      expect(
        findIssues(src).map((i) => i.rule),
        src,
      ).toContain(rule);
  });

  it('accepts the portable equivalents and comments', () => {
    const good = [
      "spawn(process.execPath, [wranglerBin(), 'dev'], { stdio: 'inherit' })",
      "execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })",
      "spawnSync('docker', ['info'], { stdio: 'ignore' })",
      "const p = join(process.cwd(), 'wrangler.jsonc');",
      "args: ['run', '--rm', '-v', `${process.cwd()}:/repo`, '-w', '/repo', image]",
      "// spawn('npx', []) would break on Windows",
    ];
    for (const src of good) expect(findIssues(src), src).toEqual([]);
  });

  it('flags sh-only npm scripts', () => {
    expect(findNpmScriptIssues({ a: 'NODE_ENV=production vite build' })).toHaveLength(1);
    expect(findNpmScriptIssues({ a: "vitest run --exclude '**/x.ts'" })).toHaveLength(1);
    expect(findNpmScriptIssues({ a: 'rm -rf dist && vite build' })).toHaveLength(1);
    expect(findNpmScriptIssues({ a: 'npm run build -w web && tsc -p scripts/tsconfig.json', b: 'vitest run --exclude "**/x.ts"' })).toEqual([]);
  });
});

describe('cross-platform guard: this repository', () => {
  it('scripts/ uses only portable process launching, paths and reviewed platform checks', () => {
    const problems: string[] = [];
    const files = tsFiles(SCRIPTS_DIR);
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const rel = relative(SCRIPTS_DIR, file).split(sep).join('/');
      const allowed = new Set((ALLOWED[rel] ?? []).map((a) => a.rule));
      for (const issue of findIssues(readFileSync(file, 'utf8')))
        if (!allowed.has(issue.rule)) problems.push(`scripts/${rel}:${issue.line} [${issue.rule}] ${issue.text}`);
    }
    expect(problems, 'See the header of scripts/test/cross-platform.test.ts for the portable alternatives').toEqual([]);
  });

  it('every reviewed exception is still needed', () => {
    for (const [rel, entries] of Object.entries(ALLOWED)) {
      const found = new Set(findIssues(readFileSync(join(SCRIPTS_DIR, ...rel.split('/')), 'utf8')).map((i) => i.rule));
      for (const { rule } of entries) expect(found.has(rule), `scripts/${rel} no longer needs the ${rule} exception`).toBe(true);
    }
  });

  it('package.json scripts avoid sh-only syntax', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_DIR, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(findNpmScriptIssues(pkg.scripts)).toEqual([]);
  });
});
