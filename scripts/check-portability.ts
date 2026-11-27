/**
 * npm run check:portability — fails if tracked files contain installation-specific identifiers
 * or credentials (constitution II; spec 008 FR-827): Cloudflare account IDs/API tokens, real D1
 * database IDs, workers.dev URLs of a specific installation, private keys, generated configs or
 * private data. Synthetic fixtures under tests/fixtures/ and `{{…}}` template placeholders are
 * allowed. Findings are printed as path:line with the matched value redacted. Run in CI.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isMain } from './lib/cli.js';

export interface Finding {
  path: string;
  /** 1-based line number; 0 for whole-file findings. */
  line: number;
  rule: string;
  /** Redacted excerpt — never the full matched value. */
  excerpt: string;
}

export const FORBIDDEN_FILES = [
  /^wrangler\.jsonc$/,
  /^wrangler\.dev\.jsonc$/,
  /\.generated\.jsonc$/,
  /^\.wm\//,
  /^\.dev\.vars$/,
  /^\.env$/,
  /^data\/private\//,
  /^backups\//,
  /\.wmbak$/,
];
const SKIP_CONTENT = [/\.(png|ttf|woff2?|ico|jpe?g|gif|webp|zip|gz|pdf)$/i, /^package-lock\.json$/, /^tests\/fixtures\//];
const ALLOWED_UUIDS = new Set(['00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-000000000000']);

/** [rule name, pattern, index of the capture group holding the sensitive value (0 = whole match)]. */
export const RULES: [string, RegExp, number][] = [
  ['Cloudflare API token assignment', /CLOUDFLARE_API_TOKEN\s*[=:]\s*["']?([A-Za-z0-9_-]{30,})/g, 1],
  ['Cloudflare account id assignment', /CLOUDFLARE_ACCOUNT_ID\s*[=:]\s*["']?([0-9a-f]{32})\b/g, 1],
  ['account_id with a value', /"account_id"\s*:\s*"([0-9a-f]{32})"/g, 1],
  ['database_id with a real UUID', /"database_id"\s*:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/g, 1],
  ['workers.dev URL of a specific installation', /https:\/\/(?!example\b|<|your-|my-|wm\.test)([a-z0-9-]+\.[a-z0-9-]+)\.workers\.dev/g, 1],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, 0],
  ['GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{36})\b/g, 1],
];

/** Shows only the first four characters of a sensitive value. */
export function redact(value: string): string {
  return value.length <= 4 ? '****' : `${value.slice(0, 4)}…(${value.length} chars)`;
}

/** Scans one file's text and returns its findings. Lines with `{{…}}` placeholders in the match are ignored. */
export function scanText(path: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((lineText, i) => {
    for (const [rule, re, group] of RULES) {
      re.lastIndex = 0;
      for (const m of lineText.matchAll(re)) {
        const value = m[group] ?? m[0];
        if (/\{\{.*\}\}/.test(m[0])) continue;
        if (rule.startsWith('database_id') && ALLOWED_UUIDS.has(value)) continue;
        findings.push({ path, line: i + 1, rule, excerpt: m[0].replace(value, redact(value)) });
      }
    }
  });
  return findings;
}

/** Scans a list of tracked paths using `read` to load file contents. */
export function scanFiles(paths: string[], read: (path: string) => string | null): Finding[] {
  const findings: Finding[] = [];
  for (const path of paths) {
    if (FORBIDDEN_FILES.some((r) => r.test(path))) {
      findings.push({ path, line: 0, rule: 'generated or private file must not be committed', excerpt: '' });
      continue;
    }
    if (SKIP_CONTENT.some((r) => r.test(path))) continue;
    const text = read(path);
    if (text !== null) findings.push(...scanText(path, text));
  }
  return findings;
}

export function main(): number {
  const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  const findings = scanFiles(tracked, (p) => {
    try {
      return readFileSync(p, 'utf8');
    } catch {
      return null;
    }
  });
  for (const f of findings) console.error(`✗ ${f.path}${f.line ? `:${f.line}` : ''}: ${f.rule}${f.excerpt ? `: ${f.excerpt}` : ''}`);
  if (findings.length) {
    console.error(`\n${findings.length} portability problem(s). Installation-specific values belong in gitignored generated files.`);
    return 1;
  }
  console.log(`✓ ${tracked.length} tracked files contain no installation-specific identifiers or credentials`);
  return 0;
}

if (isMain(import.meta.url)) process.exit(main());
