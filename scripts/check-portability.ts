/**
 * npm run check:portability: fails if tracked files contain installation-specific identifiers
 * or credentials (constitution II; spec 008 FR-827): Cloudflare account IDs/API tokens, real D1
 * database IDs, workers.dev URLs of a specific installation, private keys, generated configs or
 * private data. Synthetic fixtures under tests/fixtures/ and `{{…}}` template placeholders are
 * allowed. Findings are printed as path:line with the matched value redacted. Run in CI.
 */
import { readFileSync } from 'node:fs';
import { KIT_RULES, redact, scanFiles as kitScanFiles, trackedFiles, type Finding, type PortabilityConfig } from '@sdarc/radio-kit/ops';
import { isMain } from './lib/cli.js';

export { redact, type Finding };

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

/** Spec 011-adopt-radio-kit: radio-kit's rules, War Machines' forbidden files and synthetic fixtures. */
export const PORTABILITY: PortabilityConfig = { forbiddenFiles: FORBIDDEN_FILES, skipContent: [/^tests\/fixtures\//] };
export const RULES = KIT_RULES;

export function scanText(path: string, text: string): Finding[] {
  return kitScanFiles([path], () => text, PORTABILITY);
}

export function scanFiles(paths: string[], read: (path: string) => string | null): Finding[] {
  return kitScanFiles(paths, read, PORTABILITY);
}

export function main(): number {
  const tracked = trackedFiles();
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
