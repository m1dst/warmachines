/**
 * npm run check:portability — fails if tracked files contain installation-specific identifiers
 * or credentials (constitution II): Cloudflare account IDs/API tokens, real D1 database IDs,
 * workers.dev URLs, private keys, generated configs or private data. Run in CI on every PR.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);

const forbiddenFiles = [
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
const ALLOWED_UUIDS = new Set(['00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-000000000000']);
const patterns: [string, RegExp][] = [
  ['Cloudflare API token assignment', /CLOUDFLARE_API_TOKEN\s*[=:]\s*["']?[A-Za-z0-9_-]{30,}/],
  ['account_id with a value', /"account_id"\s*:\s*"[0-9a-f]{32}"/],
  ['database_id with a real UUID', /"database_id"\s*:\s*"([0-9a-f-]{36})"/],
  ['workers.dev URL of a specific installation', /https:\/\/(?!example\b|<|your-|my-|wm\.test)[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/],
  ['private key', /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36}\b/],
];

let problems = 0;
for (const f of tracked) {
  if (forbiddenFiles.some((r) => r.test(f))) {
    console.error(`✗ ${f}: generated or private file must not be committed`);
    problems++;
    continue;
  }
  if (/\.(png|ttf|woff2?|ico|jpg|zip)$/i.test(f) || f === 'package-lock.json') continue;
  let text: string;
  try {
    text = readFileSync(f, 'utf8');
  } catch {
    continue;
  }
  for (const [name, re] of patterns) {
    const m = re.exec(text);
    if (!m) continue;
    if (name.startsWith('database_id') && ALLOWED_UUIDS.has(m[1]!)) continue;
    console.error(`✗ ${f}: ${name}: ${m[0].slice(0, 80)}`);
    problems++;
  }
}
if (problems) {
  console.error(`\n${problems} portability problem(s). Installation-specific values belong in gitignored generated files.`);
  process.exit(1);
}
console.log(`✓ ${tracked.length} tracked files contain no installation-specific identifiers or credentials`);
