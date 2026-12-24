/**
 * Spec 008 US3/US4 checks: migrations (T044), portability (T045), rollback note (T046),
 * CI workflow (T047), deploy workflow (T056) and deploy --ci environment validation.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { destructiveProblem, forwardOnlyProblems, namingProblems } from '../check-migrations.js';
import { redact, scanFiles, scanText } from '../check-portability.js';
import { isInfraPath, main as rollbackMain, rollbackNoteProblem, rollbackSection } from '../check-rollback-note.js';
import { ACTIONLINT_IMAGE, GITLEAKS_IMAGE, steps as localCiSteps } from '../ci-local.js';
import { missingCiEnv } from '../deploy.js';
import { changedFiles, resolveBase } from '../lib/git.js';
import { isValidCustomDomain, renderWranglerConfig, siteUrlOf } from '../lib/manifest.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// ── temp git repository helpers ────────────────────────────────────────────────────────────
let repo: string;
function git(...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
    cwd: repo,
    encoding: 'utf8',
  }).trim();
}
function write(path: string, text: string): void {
  mkdirSync(join(repo, path, '..'), { recursive: true });
  writeFileSync(join(repo, path), text);
}
function commit(msg: string): string {
  git('add', '-A');
  git('commit', '-q', '-m', msg);
  return git('rev-parse', 'HEAD');
}

describe('git helpers', () => {
  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'wm-git-'));
    git('init', '-q', '-b', 'main');
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it('resolveBase rejects missing, all-zero and unknown revisions', () => {
    const sha = (write('a.txt', 'a'), commit('a'));
    expect(resolveBase(undefined, repo)).toBeNull();
    expect(resolveBase('0000000000000000000000000000000000000000', repo)).toBeNull();
    expect(resolveBase('deadbeefdeadbeefdeadbeefdeadbeefdeadbeef', repo)).toBeNull();
    expect(resolveBase(sha, repo)).toBe(sha);
  });

  it('changedFiles reports added, modified and deleted files since the merge base', () => {
    write('migrations/0001_init.sql', 'CREATE TABLE a (id INTEGER);');
    write('migrations/0002_more.sql', 'CREATE TABLE b (id INTEGER);');
    const base = commit('base');
    git('checkout', '-q', '-b', 'feature');
    write('migrations/0001_init.sql', 'CREATE TABLE a (id INTEGER, x TEXT);');
    unlinkSync(join(repo, 'migrations/0002_more.sql'));
    write('migrations/0003_new.sql', 'CREATE TABLE c (id INTEGER);');
    write('README.md', 'x');
    commit('feature');
    const changes = changedFiles(base, repo, ['migrations']);
    expect(changes).toEqual(
      expect.arrayContaining([
        { status: 'M', path: 'migrations/0001_init.sql' },
        { status: 'D', path: 'migrations/0002_more.sql' },
        { status: 'A', path: 'migrations/0003_new.sql' },
      ]),
    );
    expect(changes).toHaveLength(3);
  });
});

// ── check-migrations (T044) ─────────────────────────────────────────────────────────────────
describe('check-migrations', () => {
  it('accepts contiguous snake_case names', () => {
    expect(namingProblems(['0001_init.sql', '0002_add_games.sql'])).toEqual([]);
  });
  it('rejects bad names and numbering gaps', () => {
    expect(namingProblems(['0001_init.sql', '0003_gap.sql'])).toEqual([expect.stringContaining('expected number 0002')]);
    expect(namingProblems(['0001_Init.sql'])).toEqual([expect.stringContaining('NNNN_snake_case')]);
  });
  it('flags destructive statements unless explicitly allowed', () => {
    expect(destructiveProblem('0002_x.sql', 'DROP TABLE players;')).toMatch(/allow-destructive/);
    expect(destructiveProblem('0002_x.sql', 'delete from qsos;')).toMatch(/allow-destructive/);
    expect(destructiveProblem('0002_x.sql', '-- allow-destructive: superseded by games_v2\nDROP TABLE games;')).toBeNull();
    expect(destructiveProblem('0002_x.sql', '-- we never DROP TABLE here\nCREATE TABLE t (id INTEGER);')).toBeNull();
  });
  it('is forward-only: added files pass, modified or deleted ones fail', () => {
    expect(forwardOnlyProblems([{ status: 'A', path: 'migrations/0002_new.sql' }])).toEqual([]);
    expect(forwardOnlyProblems([{ status: 'M', path: 'migrations/0001_init.sql' }])).toEqual([expect.stringContaining('modified')]);
    expect(forwardOnlyProblems([{ status: 'D', path: 'migrations/0001_init.sql' }])).toEqual([expect.stringContaining('deleted')]);
  });
});

// ── check-portability (T045) ───────────────────────────────────────────────────────────────
describe('check-portability', () => {
  const ACCOUNT = 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6';
  const UUID = '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';

  it('detects account ids, real D1 UUIDs, installation workers.dev hosts and tokens', () => {
    const text = [
      `"account_id": "${ACCOUNT}"`,
      `CLOUDFLARE_ACCOUNT_ID=${ACCOUNT}`,
      `"database_id": "${UUID}"`,
      // Built at runtime so this file's own source does not trip the portability scan.
      `see https://war-machines-sdarc.someclub.${'workers'}.dev/`,
      `${'CLOUDFLARE_API_TOKEN'}=${'abcdefghijklmnopqrstuvwxyz'}0123456789ABCD`,
      `token ghp_${'a'.repeat(36)}`,
    ].join('\n');
    const rules = scanText('docs/x.md', text).map((f) => [f.line, f.rule]);
    expect(rules).toEqual([
      [1, 'account_id with a value'],
      [2, 'Cloudflare account id assignment'],
      // Spec 011 (adopt radio-kit), D19: radio-kit's rule names.
      [3, 'database_id with a real id'],
      [4, 'workers.dev address of an installation'],
      [5, 'Cloudflare API token assignment'],
      [6, 'GitHub token'],
    ]);
  });

  it('redacts matched values in the output', () => {
    const [f] = scanText('a.json', `"account_id": "${ACCOUNT}"`);
    expect(f!.excerpt).not.toContain(ACCOUNT);
    expect(f!.excerpt).toContain(redact(ACCOUNT));
    expect(redact(ACCOUNT)).toBe('a1b2…(32 chars)');
  });

  it('ignores placeholders, the local all-zero D1 id and example hosts', () => {
    const text = [
      '"account_id": "{{ACCOUNT_ID}}"',
      '"database_id": "00000000-0000-0000-0000-000000000000"',
      'https://your-worker.your-subdomain.workers.dev',
      'https://example.workers.dev',
    ].join('\n');
    expect(scanText('wrangler.jsonc.example', text)).toEqual([]);
  });

  it('skips tests/fixtures content but rejects generated and private files', () => {
    const read = () => `"account_id": "${ACCOUNT}"`;
    expect(scanFiles(['tests/fixtures/synthetic/a.json'], read)).toEqual([]);
    expect(scanFiles(['wrangler.jsonc', '.dev.vars', 'backups/x.wmbak'], read).map((f) => f.line)).toEqual([0, 0, 0]);
    expect(scanFiles(['docs/a.md'], read)).toHaveLength(1);
  });

  it('passes on this repository', () => {
    const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
    const findings = scanFiles(tracked, (p) => {
      try {
        return readFileSync(join(ROOT, p), 'utf8');
      } catch {
        return null;
      }
    });
    expect(findings).toEqual([]);
  });
});

// ── check-rollback-note (T046) ─────────────────────────────────────────────────────────────
describe('check-rollback-note', () => {
  it('classifies infrastructure paths', () => {
    for (const p of ['migrations/0002_x.sql', 'scripts/deploy.ts', 'wrangler.jsonc.example', '.github/workflows/ci.yml']) expect(isInfraPath(p)).toBe(true);
    for (const p of ['apps/web/src/App.tsx', 'docs/CI_SETUP.md', 'wrangler.jsonc']) expect(isInfraPath(p)).toBe(false);
  });

  it('extracts the section text without HTML comments, up to the next heading', () => {
    expect(rollbackSection('## Summary\nx\n## Rollback\n<!-- hint -->\nRevert; no data change.\n## Other\ny')).toBe('Revert; no data change.');
    expect(rollbackSection('## Rollback\n\n<!-- only the template hint -->\n')).toBe('');
    expect(rollbackSection('## Summary\nnothing')).toBeNull();
  });

  it('requires a non-empty section only for infrastructure changes', () => {
    expect(rollbackNoteProblem(['apps/web/src/App.tsx'], '')).toBeNull();
    // Spec 011 (adopt radio-kit), D18: radio-kit's wording, and a "Rollback: …" line also counts.
    expect(rollbackNoteProblem(['migrations/0002_x.sql'], '## Summary\nx')).toMatch(/no "Rollback" note/);
    expect(rollbackNoteProblem(['migrations/0002_x.sql'], 'Rollback: revert this PR.')).toBeNull();
    expect(rollbackNoteProblem(['scripts/deploy.ts'], '## Rollback\n<!-- fill me -->')).toMatch(/is empty/);
    expect(rollbackNoteProblem(['.github/workflows/ci.yml'], '## Rollback\nRevert this PR.')).toBeNull();
  });

  describe('main against a git repository', () => {
    let base: string;
    beforeEach(() => {
      repo = mkdtempSync(join(tmpdir(), 'wm-rollback-'));
      git('init', '-q', '-b', 'main');
      write('README.md', 'x');
      base = commit('base');
      git('checkout', '-q', '-b', 'feature');
      vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
      vi.restoreAllMocks();
      rmSync(repo, { recursive: true, force: true });
    });

    it('exits 1 for an infrastructure change without a rollback note, 0 with one', () => {
      write('migrations/0002_x.sql', 'CREATE TABLE x (id INTEGER);');
      commit('infra');
      expect(rollbackMain(['--base', base], { PR_BODY: '## Summary\nAdds x' }, repo)).toBe(1);
      expect(rollbackMain(['--base', base], { PR_BODY: '## Rollback\nForward fix: 0003 drops x.' }, repo)).toBe(0);
    });

    it('exits 0 for non-infrastructure changes and 1 when the base cannot be resolved', () => {
      write('docs/a.md', 'x');
      commit('docs');
      expect(rollbackMain(['--base', base], { PR_BODY: '' }, repo)).toBe(0);
      expect(rollbackMain([], { PR_BODY: '' }, repo)).toBe(1);
    });
  });
});

// ── deploy --ci (T055 subset) ──────────────────────────────────────────────────────────────
describe('deploy --ci environment', () => {
  it('lists missing or blank required variables', () => {
    expect(missingCiEnv({})).toEqual(['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'WM_INSTALLATION_ID']);
    expect(missingCiEnv({ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: ' ', WM_INSTALLATION_ID: 'war-machines-x' })).toEqual(['CLOUDFLARE_ACCOUNT_ID']);
    expect(missingCiEnv({ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a', WM_INSTALLATION_ID: 'w' })).toEqual([]);
  });
});

// ── workflow files (T047, T056) ────────────────────────────────────────────────────────────
// Normalise CRLF (Windows checkouts with core.autocrlf) so the line-based patterns hold everywhere.
const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8').replace(/\r\n/g, '\n');
const deploy = readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8').replace(/\r\n/g, '\n');

/** The text of one top-level job block (from `  <name>:` to the next two-space-indented key). */
function job(yaml: string, name: string): string {
  const m = new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^  [a-z][\\w-]*:\\n|(?![\\s\\S]))`, 'm').exec(yaml);
  if (!m) throw new Error(`job ${name} not found`);
  return m[1]!;
}

function expectActionsPinned(yaml: string): void {
  const uses = [...yaml.matchAll(/uses:\s*([^\s#]+)/g)].map((m) => m[1]!);
  expect(uses.length).toBeGreaterThan(0);
  for (const u of uses) expect(u, u).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
}

describe('CI workflow (ci.yml)', () => {
  it('runs on pull requests and pushes to main with read-only permissions and no secrets', () => {
    expect(ci).toMatch(/^name: CI$/m);
    expect(ci).toMatch(/^ {2}pull_request:/m);
    expect(ci).toMatch(/push:\n\s+branches: \[main\]/);
    expect(ci).toMatch(/^permissions:\n {2}contents: read$/m);
    // radio-kit is public: npm ci installs it with no token, so CI reads no secrets.
    expect(ci).not.toMatch(/secrets\.|RADIO_KIT_TOKEN|x-access-token/);
    expect(ci).toMatch(/group: ci-\$\{\{ github\.ref \}\}/);
  });

  it('validate runs every contract step in order', () => {
    const v = job(ci, 'validate');
    const steps = [
      'fetch-depth: 0',
      'npm ci',
      'npm run lint',
      'npm run format:check',
      'npm run typecheck',
      'npm run test:unit:core',
      'npm run test:integration',
      'npm run build',
      'npm run migrations:check -- --base',
      'npm run check:portability',
      'npm run check:kit-pin -- --strict',
      'npm run check:no-duplicates',
      'npm run traceability',
      'npm run check:rollback-note -- --base',
      'npm audit --audit-level=high',
    ];
    let at = -1;
    for (const s of steps) {
      const i = v.indexOf(s, at + 1);
      expect(i, s).toBeGreaterThan(at);
      at = i;
    }
    expect(v).toMatch(/if: github\.event_name == 'pull_request'\n\s+run: npm run check:rollback-note/);
    expect(v).toContain('PR_BODY: ${{ github.event.pull_request.body }}');
  });

  it('passes untrusted PR text through env, never inline in run scripts', () => {
    for (const line of ci.split('\n').filter((l) => /^\s*run:/.test(l))) expect(line).not.toMatch(/\$\{\{/);
  });

  it('has the scripts-tests, e2e, secret-scan and actionlint jobs', () => {
    expect(job(ci, 'scripts-tests')).toMatch(/runs-on: ubuntu-latest[\s\S]*npm ci[\s\S]*npm run test:scripts\n\s+- run: npm run dev -- --setup-only$/m);
    // e2e runs beside validate (shorter critical path); Deploy still needs the whole run to pass.
    expect(job(ci, 'e2e')).not.toMatch(/needs:/);
    expect(job(ci, 'e2e')).toMatch(/playwright install --with-deps chromium[\s\S]*npm run test:e2e[\s\S]*if: failure\(\)/);
    expect(job(ci, 'secret-scan')).toMatch(/fetch-depth: 0[\s\S]*ghcr\.io\/gitleaks\/gitleaks:v\d+\.\d+\.\d+[\s\S]*--config \.gitleaks\.toml/);
    expect(job(ci, 'actionlint')).toMatch(/rhysd\/actionlint:\d+\.\d+\.\d+/);
  });

  it('runs on Linux only (ADR-0019: no paid Windows/macOS runners)', () => {
    const runners = [...ci.matchAll(/runs-on: (\S+)/g)].map((m) => m[1]);
    expect(runners.length).toBeGreaterThan(0);
    for (const r of runners) expect(r).toBe('ubuntu-latest');
  });

  it('pins third-party actions to full commit SHAs', () => expectActionsPinned(ci));

  // Least privilege: no job needs git credentials after checkout, so none are kept.
  it('every job that runs npm ci checks out without keeping credentials', () => {
    for (const name of ['validate', 'scripts-tests', 'e2e']) {
      const j = job(ci, name);
      expect(j, name).toContain('npm ci');
      expect(j, name).toMatch(/actions\/checkout@[0-9a-f]{40}[^\n]*\n\s+with:\n(?:\s+[\w-]+: [^\n]*\n|\s+#[^\n]*\n)*?\s+persist-credentials: false/);
    }
  });
});

describe('Deploy workflow (deploy.yml)', () => {
  it('runs after CI on main or by manual dispatch, serialised and read-only', () => {
    expect(deploy).toMatch(/^name: Deploy$/m);
    expect(deploy).toMatch(/workflow_run:\n\s+workflows: \[CI\]\n\s+types: \[completed\]\n\s+branches: \[main\]/);
    expect(deploy).toMatch(/^ {2}workflow_dispatch:/m);
    expect(deploy).toMatch(/^concurrency:\n {2}group: deploy-main\n {2}cancel-in-progress: false$/m);
    expect(deploy).toMatch(/^permissions:\n {2}contents: read$/m);
  });

  it('preflight only proceeds for successful push runs of this repository', () => {
    const p = job(deploy, 'preflight');
    expect(p).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(p).toContain("github.event.workflow_run.event == 'push'");
    expect(p).toContain('github.event.workflow_run.head_repository.full_name == github.repository');
    expect(p).toContain("github.ref == 'refs/heads/main'");
  });

  it('gates deployment on the token secret and installation variable via env', () => {
    const p = job(deploy, 'preflight');
    expect(p).toContain("HAS_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN != '' }}");
    expect(p).toContain("HAS_INSTALLATION: ${{ vars.WM_INSTALLATION_ID != '' }}");
    expect(p).toContain('::notice::Deployment not configured. See docs/CI_SETUP.md');
    expect(job(deploy, 'deploy')).toContain("if: needs.preflight.outputs.configured == 'true'");
  });

  it('deploys the validated commit with environment values only', () => {
    const d = job(deploy, 'deploy');
    expect(d).toContain('ref: ${{ github.event.workflow_run.head_sha || github.sha }}');
    expect(d).toContain('run: npm run deploy -- --ci');
    expect(d).toContain('CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID || secrets.CLOUDFLARE_ACCOUNT_ID }}');
    expect(d).toContain('WM_INSTALLATION_ID: ${{ vars.WM_INSTALLATION_ID }}');
    expect(d).toContain('WM_BUILD_ID: ${{ github.event.workflow_run.head_sha || github.sha }}');
  });

  it('never echoes or inlines secrets in run scripts', () => {
    expect(deploy).not.toMatch(/echo[^\n]*secrets\./);
    for (const line of deploy.split('\n').filter((l) => /^\s*run:/.test(l))) expect(line).not.toMatch(/secrets\./);
  });

  it('pins third-party actions to full commit SHAs', () => expectActionsPinned(deploy));
});

describe('npm run ci:local stays in sync with ci.yml', () => {
  // Commands ci.yml runs that ci:local deliberately leaves out (it reuses the local install).
  const NOT_LOCAL = ['npm ci', 'npx playwright install --with-deps chromium'];
  const ciCommands = ci
    .split('\n')
    .map((l) => /^\s*(?:- )?run: ((?:npm|npx) .+)$/.exec(l)?.[1])
    .filter((c): c is string => !!c && !NOT_LOCAL.includes(c));

  it('runs the same npm commands in the same order', () => {
    const local = localCiSteps({ base: 'abc123', prBody: '' })
      .filter((s) => !s.docker)
      .map((s) => s.workflow);
    expect(local).toHaveLength(ciCommands.length);
    ciCommands.forEach((cmd, i) => expect(cmd.startsWith(local[i]!), `${cmd} vs ${local[i]}`).toBe(true));
  });

  it('uses the same gitleaks and actionlint images', () => {
    expect(ci).toContain(GITLEAKS_IMAGE);
    expect(ci).toContain(ACTIONLINT_IMAGE);
  });
});

describe('custom domain', () => {
  const base = {
    workerName: 'club-wm',
    databaseName: 'club-wm-db',
    databaseId: '00000000-0000-4000-8000-000000000000',
    environment: 'production' as const,
    installationId: 'club-wm',
    appVersion: '1.0.0',
    buildId: 'abc1234',
  };

  it('accepts plain hostnames and rejects URLs, wildcards, ports and workers.dev', () => {
    for (const h of ['warmachines.sdarc.net', 'wm.example.org', 'a-b.c-d.example.co.uk']) expect(isValidCustomDomain(h), h).toBe(true);
    for (const h of [
      'https://wm.example.org',
      '*.example.org',
      'wm.example.org:443',
      'localhost',
      'WM.Example.org',
      'x.club.workers.dev',
      'wm.example.org/path',
      '',
    ])
      expect(isValidCustomDomain(h), h).toBe(false);
  });

  it('renders a Workers Custom Domain route only when configured', () => {
    expect(renderWranglerConfig(base)).not.toContain('"routes"');
    const withDomain = renderWranglerConfig({ ...base, customDomain: 'warmachines.sdarc.net' });
    expect(withDomain).toContain('"routes": [{ "pattern": "warmachines.sdarc.net", "custom_domain": true }],');
    expect(withDomain).toContain('"workers_dev": true');
    expect(() => renderWranglerConfig({ ...base, customDomain: 'https://evil/"' })).toThrow(/Invalid custom domain/);
  });

  it('the deploy workflow passes WM_CUSTOM_DOMAIN from a repository variable', () => {
    expect(job(deploy, 'deploy')).toContain('WM_CUSTOM_DOMAIN: ${{ vars.WM_CUSTOM_DOMAIN }}');
  });
});

describe('siteUrlOf (smoke checks and doctor test the public address)', () => {
  it('prefers the custom domain, else the workers.dev address', () => {
    const workerUrl = 'https://wm.example.workers.dev';
    expect(siteUrlOf({ workerUrl, customDomain: 'warmachines.sdarc.net' })).toBe('https://warmachines.sdarc.net');
    expect(siteUrlOf({ workerUrl })).toBe(workerUrl);
    expect(siteUrlOf(null)).toBeUndefined();
  });
});
