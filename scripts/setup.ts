/**
 * npm run setup — guided, idempotent bootstrap of an independent War Machines installation in
 * YOUR Cloudflare account (Free plan: one Worker + one D1 database). Safe to re-run: existing
 * resources and player data are detected and kept; nothing is ever deleted.
 *
 * Non-interactive: npm run setup -- --yes --installation-id my-club-wm --club-name "My ARC"
 *   [--account-id <id>] [--registration open|allowlist|closed] [--leaderboard public|members]
 *   [--allowance 250] [--fleet standard-14] [--custom-domain warmachines.example.org | --custom-domain none]
 *   [--update-settings] [--skip-deploy]
 */
import { execFileSync } from 'node:child_process';
import { FLEET_PRESETS } from '@war-machines/game-engine';
import { bool, num, parseArgs, str } from './lib/args.js';
import { D1 } from './lib/d1.js';
import { ensureD1, whoami } from './lib/cloudflare.js';
import { isValidCustomDomain, isValidInstallationId, packageVersion, readManifest, writeManifest, type InstallationManifest } from './lib/manifest.js';
import { applyRemoteMigrations, buildFrontend, deploy, rulesFromChoices, settingsSeedSql, writeProductionConfig, type ClubChoices } from './lib/provision.js';
import { ask, choose, confirm, interactive, log } from './lib/prompt.js';
import { printSmoke, runSmoke, waitForHealthy, waitForVersion } from './lib/smoke.js';
import { wrangler } from './lib/wrangler.js';

const TOTAL = 12;

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);
}

async function main(): Promise<void> {
  const args = parseArgs();
  const prior = readManifest();
  console.log('War Machines setup — independent installation for your club on Cloudflare (Free plan).\n');

  // 1. Prerequisites
  log.step(1, TOTAL, 'Checking prerequisites');
  const [major, minor] = process.versions.node.split('.').map(Number) as [number, number];
  if (major < 22 || (major === 22 && minor < 12)) throw new Error(`Node.js 22.12+ is required (found ${process.versions.node}).`);
  log.ok(`Node.js ${process.versions.node}`);
  const wv = (await wrangler(['--version'])).stdout.trim().split('\n').pop();
  log.ok(`Wrangler ${wv} (project-local)`);
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    log.ok('git available');
  } catch {
    log.warn('git not found — fine for deployment, needed for contributing');
  }
  try {
    execFileSync('specify', ['version'], { stdio: 'ignore' });
    log.ok('Spec Kit CLI available (optional)');
  } catch {
    log.info('Spec Kit CLI not installed (optional; only needed to change specifications)');
  }

  // 2. Cloudflare authentication and account
  log.step(2, TOTAL, 'Cloudflare authentication');
  let who = await whoami();
  if (!who.loggedIn) {
    if (process.env.CLOUDFLARE_API_TOKEN)
      throw new Error('CLOUDFLARE_API_TOKEN is set but not valid. Check the token and its permissions (see docs/CI_SETUP.md).');
    if (!interactive()) throw new Error('Not logged in to Cloudflare. Run interactively (browser login) or set CLOUDFLARE_API_TOKEN.');
    log.info('Opening the Cloudflare login page in your browser…');
    await wrangler(['login'], { inherit: true });
    who = await whoami();
    if (!who.loggedIn) throw new Error('Cloudflare login did not complete.');
  }
  log.ok(`Logged in${who.email ? ` as ${who.email}` : ''}`);
  let accountId = str(args, 'account-id', process.env.CLOUDFLARE_ACCOUNT_ID ?? prior?.accountId);
  if (!accountId) {
    if (who.accounts.length === 1) accountId = who.accounts[0]!.id;
    else if (who.accounts.length > 1) {
      who.accounts.forEach((a, i) => console.log(`    ${i + 1}) ${a.name} (${a.id})`));
      const pick = Number(await ask('  Which account should host the installation? Number', '1'));
      accountId = who.accounts[Math.max(0, pick - 1)]?.id;
    }
  }
  if (!accountId) throw new Error('Could not determine the Cloudflare account. Pass --account-id.');
  const accountName = who.accounts.find((a) => a.id === accountId)?.name ?? accountId;
  log.ok(`Account: ${accountName}`);
  const cfEnv = { CLOUDFLARE_ACCOUNT_ID: accountId };

  // 3. Installation choices
  log.step(3, TOTAL, 'Installation settings');
  const clubName = str(args, 'club-name') ?? (await ask('  Club name', prior?.clubName ?? 'My Amateur Radio Club'));
  let installationId = str(args, 'installation-id') ?? prior?.installationId ?? `${slug(clubName) || 'club'}-war-machines`;
  if (!str(args, 'installation-id') && !prior) installationId = await ask('  Installation id (Worker name, lowercase)', installationId);
  if (!isValidInstallationId(installationId)) throw new Error(`Invalid installation id "${installationId}" — use 3–42 lowercase letters, digits and dashes.`);
  const registrationMode =
    (str(args, 'registration') as ClubChoices['registrationMode']) ?? (await choose('  Registration policy', ['open', 'allowlist', 'closed'] as const, 'open'));
  const leaderboardVisibility =
    (str(args, 'leaderboard') as ClubChoices['leaderboardVisibility']) ?? (await choose('  Leaderboard visibility', ['public', 'members'] as const, 'public'));
  const qsoAllowance = args.flags.allowance ? num(args, 'allowance', 250) : Number(await ask('  Monthly FT8 QSO allowance', '250'));
  const fleetPreset = str(args, 'fleet') ?? (await choose('  Fleet preset', Object.keys(FLEET_PRESETS), 'standard-14'));
  // Optional custom domain: a hostname in a zone on this Cloudflare account; "none" removes it.
  const domainArg = str(args, 'custom-domain');
  const domainAnswer =
    domainArg ??
    (bool(args, 'yes') ? (prior?.customDomain ?? '') : await ask('  Custom domain (optional, blank for workers.dev only)', prior?.customDomain ?? ''));
  const customDomain = ['', 'none'].includes(domainAnswer.trim().toLowerCase()) ? undefined : domainAnswer.trim().toLowerCase();
  if (customDomain && !isValidCustomDomain(customDomain))
    throw new Error(`Invalid custom domain "${customDomain}". Use a hostname such as warmachines.example.org.`);
  const choices: ClubChoices = { clubName, registrationMode, leaderboardVisibility, qsoAllowance, fleetPreset };
  rulesFromChoices(choices); // validates and checks fleet feasibility early
  const databaseName = `${installationId}-db`;
  console.log(
    `\n  This will create or reuse, in Cloudflare account "${accountName}":\n    • Worker "${installationId}" (Free plan) on workers.dev${customDomain ? ` and https://${customDomain}` : ''}\n    • D1 database "${databaseName}" (Free plan)\n  Existing data is never deleted.`,
  );
  if (!bool(args, 'yes') && !(await confirm('  Proceed?', true))) {
    console.log('Aborted. Nothing was changed.');
    return;
  }

  // 4. D1
  log.step(4, TOTAL, 'D1 database');
  const { db, created } = await ensureD1(databaseName, cfEnv);
  log.ok(`${created ? 'Created' : 'Found existing'} D1 database ${db.name}`);

  // 5. Generated config + manifest
  log.step(5, TOTAL, 'Generating wrangler.jsonc (gitignored) and installation manifest');
  const config = writeProductionConfig({ workerName: installationId, databaseName, databaseId: db.uuid, accountId, installationId, customDomain });
  const now = new Date().toISOString();
  const manifest: InstallationManifest = {
    schemaVersion: 1,
    installationId,
    workerName: installationId,
    databaseName,
    databaseId: db.uuid,
    accountId,
    clubName,
    workerUrl: prior?.workerUrl,
    customDomain,
    createdAt: prior?.createdAt ?? now,
    updatedAt: now,
    lastDeploy: prior?.lastDeploy,
  };
  writeManifest(manifest);
  log.ok('wrangler.jsonc and .wm/installation.json written (no secrets)');

  // 6. Secrets
  log.step(6, TOTAL, 'Secrets');
  log.info('IP_HASH_SALT is generated randomly and uploaded with the deployment if missing (never printed).');
  log.info(
    'Optional Turnstile: `npx wrangler secret put TURNSTILE_SECRET_KEY` then `npm run admin -- settings set turnstile.siteKey \'"<site key>"\' --env remote`.',
  );

  // 7. Migrations
  log.step(7, TOTAL, 'Applying database migrations');
  await applyRemoteMigrations(config);
  log.ok('Migrations up to date');

  // 8. Settings seed
  log.step(8, TOTAL, 'Seeding club settings and game rules');
  const update =
    bool(args, 'update-settings') ||
    (prior !== null && interactive() && (await confirm('  Update existing club settings with the answers above? (affects future months only)', false)));
  const remote = new D1({ target: 'remote', config });
  await remote.exec(settingsSeedSql(choices, Math.floor(Date.now() / 1000), update));
  log.ok(update ? 'Settings updated' : 'Settings seeded (existing values kept)');

  // 9. Organiser capability
  log.step(9, TOTAL, 'Organiser access');
  const players = await remote.first<{ n: number }>('SELECT COUNT(*) AS n FROM players');
  await remote.close();
  log.ok(
    `Organiser tools work through your Cloudflare login (npm run admin -- … --env remote). ${players?.n ?? 0} players registered. No admin web endpoint exists.`,
  );

  if (bool(args, 'skip-deploy')) {
    console.log('\n--skip-deploy given: stopping before build/deploy.');
    return;
  }

  // 10. Build and deploy
  log.step(10, TOTAL, 'Building and deploying');
  await buildFrontend();
  const { url, uploadedSecrets } = await deploy(config);
  if (uploadedSecrets.length) log.ok(`Uploaded secrets: ${uploadedSecrets.join(', ')}`);
  const workerUrl = url ?? manifest.workerUrl;
  if (!workerUrl) throw new Error('Deployment succeeded but the workers.dev URL could not be determined. Check the Cloudflare dashboard.');
  log.ok(`Deployed to ${workerUrl}`);

  // 11. Smoke checks
  log.step(11, TOTAL, 'Smoke checks');
  if (!(await waitForHealthy(workerUrl))) log.warn('The site did not respond within 2 minutes; new workers.dev routes can take a little longer.');
  await waitForVersion(workerUrl, packageVersion());
  const storedName = await remote.first<{ value_json: string }>("SELECT value_json FROM settings WHERE key = 'club.name'");
  const ok = printSmoke(
    await runSmoke(workerUrl, { clubName: storedName ? (JSON.parse(storedName.value_json) as string) : undefined, version: packageVersion() }),
  );
  writeManifest({ ...manifest, workerUrl, lastDeploy: { at: new Date().toISOString(), version: packageVersion(), build: 'setup', url: workerUrl } });

  // 12. Handover
  log.step(12, TOTAL, ok ? 'Installation ready' : 'Installation deployed with failing smoke checks');
  console.log(`
  Website:        ${customDomain ? `https://${customDomain}  (also ${workerUrl})` : workerUrl}
  Worker / D1:    ${installationId} / ${databaseName} (account ${accountName})
  Manifest:       .wm/installation.json (safe to keep; contains no secrets)

  Organiser handover checklist:
   1. Open the website and register your own callsign with a test log.
   2. Store your access key in a password manager.
   3. ${registrationMode === 'allowlist' ? 'Add members: npm run admin -- allowlist add <CALL> --env remote' : 'Share the link with members; close registration later with: npm run admin -- registration mode closed --env remote'}
   4. Schedule backups: npm run backup -- --env remote --encrypt   (see docs/BACKUP_RESTORE.md)
   5. Optional CI/CD: see docs/CI_SETUP.md (GitHub secrets CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID; variable WM_INSTALLATION_ID=${installationId})
   6. Review free-tier limits: docs/FREE_TIER_BUDGET.md
`);
  if (!ok) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(
    `\nSetup stopped: ${e instanceof Error ? e.message : String(e)}\nNothing was deleted. Fix the problem and re-run \`npm run setup\` — completed steps are detected and skipped.`,
  );
  process.exit(1);
});
