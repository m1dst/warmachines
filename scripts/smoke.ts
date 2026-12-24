/**
 * npm run smoke [-- --url https://...]  (read-only checks). Without --url: the site's custom domain
 * from the manifest when it has one, else its workers.dev address. A bare URL works as well.
 */
import { parseArgs, str } from './lib/args.js';
import { readManifest, siteUrlOf } from './lib/manifest.js';
import { printSmoke, runSmoke, waitForHealthy } from './lib/smoke.js';

const args = parseArgs();
const url = (str(args, 'url') ?? args._[0] ?? siteUrlOf(readManifest()) ?? '').replace(/\/$/, '');
if (!url) {
  console.error('Pass --url or run setup first.');
  process.exit(1);
}
console.log(`Smoke checks for ${url}`);
if (!(await waitForHealthy(url, 60_000))) console.log('  ! health endpoint not responding yet');
const ok = printSmoke(await runSmoke(url, { clubName: str(args, 'club-name') }));
process.exit(ok ? 0 : 1);
