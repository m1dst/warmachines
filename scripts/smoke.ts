/** npm run smoke -- --url https://<worker>.<subdomain>.workers.dev  (read-only checks) */
import { parseArgs, str } from './lib/args.js';
import { readManifest } from './lib/manifest.js';
import { printSmoke, runSmoke, waitForHealthy } from './lib/smoke.js';

const args = parseArgs();
const url = (str(args, 'url') ?? readManifest()?.workerUrl ?? '').replace(/\/$/, '');
if (!url) {
  console.error('Pass --url or run setup first.');
  process.exit(1);
}
console.log(`Smoke checks for ${url}`);
if (!(await waitForHealthy(url, 60_000))) console.log('  ! health endpoint not responding yet');
const ok = printSmoke(await runSmoke(url, { clubName: str(args, 'club-name') }));
process.exit(ok ? 0 : 1);
