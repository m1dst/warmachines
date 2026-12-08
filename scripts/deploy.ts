/**
 * npm run deploy — non-interactive, idempotent deployment of an EXISTING installation
 * (used by GitHub Actions and by organisers after pulling updates):
 *   resolve D1 by name → render wrangler.jsonc → record the Time Travel bookmark (rollback
 *   handle) → apply forward-only migrations → build → deploy (uploading IP_HASH_SALT only if
 *   missing) → smoke checks.
 * Inputs: --installation-id | WM_INSTALLATION_ID | .wm/installation.json;
 *         CLOUDFLARE_API_TOKEN (CI) or a Wrangler login; CLOUDFLARE_ACCOUNT_ID (optional).
 * Flags: --skip-build, --skip-smoke, --dry-run (bundle + validate only; no account needed),
 *        --ci (environment values only: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and
 *        WM_INSTALLATION_ID are required, the local manifest is ignored; exit 2 if any is missing).
 * Optional: WM_CUSTOM_DOMAIN (or manifest customDomain) adds a Workers Custom Domain route; the
 *        hostname must be in a zone on the same Cloudflare account (docs/CI_SETUP.md). With one,
 *        the workers.dev address is turned off and the smoke checks run against the domain, so the
 *        site has a single public address that zone rules (rate limiting) fully cover. With an API
 *        token, the zone's /api/ rate-limiting rule is added when missing (radio-kit ADR-0006).
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describeRateLimit, ensureApiRateLimit } from '@sdarc/radio-kit/ops';
import { bool, parseArgs, str } from './lib/args.js';
import { isMain } from './lib/cli.js';
import { findD1, whoami } from './lib/cloudflare.js';
import { LOCAL_DB_ID, packageVersion, readManifest, renderWranglerConfig, writeManifest, isValidInstallationId, isValidCustomDomain } from './lib/manifest.js';
import { applyRemoteMigrations, buildFrontend, buildId, deploy, writeProductionConfig } from './lib/provision.js';
import { printSmoke, runSmoke, waitForHealthy, waitForVersion } from './lib/smoke.js';
import { parseJsonOutput, wrangler } from './lib/wrangler.js';

export const CI_REQUIRED_ENV = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'WM_INSTALLATION_ID'] as const;

/** Names of required CI environment variables that are missing or empty. */
export function missingCiEnv(env: NodeJS.ProcessEnv): string[] {
  return CI_REQUIRED_ENV.filter((k) => !env[k]?.trim());
}

/** Current D1 Time Travel bookmark (the point-in-time restore handle), or null if unavailable. */
async function currentBookmark(config: string, env: Record<string, string | undefined>): Promise<string | null> {
  const r = await wrangler(['d1', 'time-travel', 'info', 'DB', '-c', config, '--json'], { allowFailure: true, env });
  if (r.code !== 0) return null;
  try {
    return parseJsonOutput<{ bookmark?: string }>(r.stdout).bookmark ?? null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const args = parseArgs();
  const ci = bool(args, 'ci');
  if (ci) {
    const missing = missingCiEnv(process.env);
    if (missing.length) {
      console.error(`Deploy failed: --ci needs environment variable(s) ${missing.join(', ')}. See docs/CI_SETUP.md.`);
      process.exit(2);
    }
  }
  const manifest = ci ? null : readManifest();
  const installationId = str(args, 'installation-id') ?? process.env.WM_INSTALLATION_ID ?? manifest?.installationId;
  if (!installationId || !isValidInstallationId(installationId))
    throw new Error('No installation id. Pass --installation-id, set WM_INSTALLATION_ID, or run `npm run setup` first.');
  const databaseName = `${installationId}-db`;
  const customDomain = process.env.WM_CUSTOM_DOMAIN?.trim().toLowerCase() || manifest?.customDomain || undefined;
  if (customDomain && !isValidCustomDomain(customDomain))
    throw new Error(`Invalid custom domain "${customDomain}" (WM_CUSTOM_DOMAIN / manifest customDomain): use a hostname such as warmachines.example.org.`);

  if (bool(args, 'dry-run')) {
    // Validates the Worker bundle and assets without touching any Cloudflare account.
    const config = join(process.cwd(), 'wrangler.dryrun.generated.jsonc');
    writeFileSync(
      config,
      renderWranglerConfig({
        workerName: installationId,
        databaseName,
        databaseId: LOCAL_DB_ID,
        environment: 'production',
        installationId,
        appVersion: packageVersion(),
        buildId: buildId(),
        customDomain,
      }),
    );
    if (!bool(args, 'skip-build')) await buildFrontend();
    await wrangler(['deploy', '-c', config, '--dry-run', '--outdir', join('.wrangler', 'dryrun')], { inherit: true });
    console.log('✓ Dry run succeeded: Worker bundles and assets validate.');
    return;
  }

  // In --ci mode the token and account id are given explicitly. `wrangler whoami` needs user-level
  // permissions that the minimal account-scoped CI token does not have, so it is skipped there;
  // the first D1 call below reports Cloudflare's own error if the token is wrong.
  let detected: string | undefined;
  if (!ci) {
    const who = await whoami();
    if (!who.loggedIn)
      throw new Error(
        `Not authenticated to Cloudflare. Set CLOUDFLARE_API_TOKEN or run \`npx wrangler login\`.${who.error ? `\nWrangler said: ${who.error}` : ''}`,
      );
    if (who.accounts.length === 1) detected = who.accounts[0]!.id;
  }
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? manifest?.accountId ?? detected;
  const env = accountId ? { CLOUDFLARE_ACCOUNT_ID: accountId } : {};
  const db = await findD1(databaseName, env);
  if (!db) throw new Error(`D1 database "${databaseName}" not found in this account. Run \`npm run setup\` once to create the installation.`);
  console.log(`• Installation ${installationId}, database ${db.name}`);
  // A custom domain is the site's only address: workers.dev would bypass the zone's rules.
  const config = writeProductionConfig({
    workerName: installationId,
    databaseName,
    databaseId: db.uuid,
    accountId,
    installationId,
    customDomain,
    workersDev: !customDomain,
  });
  if (customDomain) console.log(`• Custom domain: ${customDomain} (Workers Custom Domain; workers.dev turned off)`);

  const bookmark = await currentBookmark(config, env);
  console.log(
    bookmark
      ? `• Time Travel bookmark before migrations (rollback handle): ${bookmark}`
      : '! Could not read the Time Travel bookmark; restore by timestamp if a rollback is needed.',
  );
  console.log('• Applying migrations (forward-only)…');
  try {
    await applyRemoteMigrations(config);
  } catch (e) {
    if (bookmark) console.error(`Migrations failed. Nothing was deployed. Restore point: --bookmark ${bookmark}`);
    throw e;
  }
  if (!bool(args, 'skip-build')) await buildFrontend();
  console.log('• Deploying…');
  const { url, uploadedSecrets } = await deploy(config);
  const workerUrl = customDomain ? null : (url ?? manifest?.workerUrl);
  // The address the site answers on: the custom domain when there is one (workers.dev is off).
  const siteUrl = customDomain ? `https://${customDomain}` : workerUrl;
  if (uploadedSecrets.length) console.log(`• Uploaded missing secrets: ${uploadedSecrets.join(', ')}`);
  console.log(`✓ Deployed ${packageVersion()} to ${siteUrl ?? '(URL unknown)'}`);

  let ok = true;
  let customOk: boolean | null = null;
  if (!bool(args, 'skip-smoke') && siteUrl) {
    console.log('• Smoke checks:');
    const healthy = await waitForHealthy(siteUrl);
    if (customDomain) {
      customOk = healthy;
      if (!healthy)
        console.log(
          `! ${siteUrl} is not answering. A brand-new custom domain can take a few minutes (DNS + certificate), so the checks below may fail: re-run the deploy shortly.`,
        );
    }
    // The new version can take a few seconds to replace the old one; check the deployed version.
    const live = await waitForVersion(siteUrl, packageVersion());
    if (live !== packageVersion()) console.log(`! Still serving ${live ?? 'an unknown version'} after 90 s; the version check below will say so.`);
    ok = printSmoke(await runSmoke(siteUrl, { version: packageVersion() }));
  }
  // The zone's /api/ flood guard (radio-kit ADR-0006): added when missing, never a failure.
  const rateLimit = customDomain ? describeRateLimit(await ensureApiRateLimit({ hostname: customDomain, token: process.env.CLOUDFLARE_API_TOKEN })) : null;
  if (rateLimit) console.log(rateLimit);
  if (manifest)
    writeManifest({
      ...manifest,
      workerUrl: workerUrl ?? manifest.workerUrl,
      lastDeploy: { at: new Date().toISOString(), version: packageVersion(), build: buildId(), url: siteUrl ?? undefined },
    });
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### War Machines deployed\n\n- Version: ${packageVersion()}\n- Build: ${buildId()}\n- URL: ${siteUrl ?? 'unknown'}${customDomain ? ` (custom domain; workers.dev off)${customOk === false ? ' ❌ not answering' : ''}` : ''}\n- D1 bookmark before migrations: ${bookmark ? `\`${bookmark}\`` : 'unavailable'}\n- Smoke checks: ${ok ? 'passed ✅' : 'FAILED ❌'}\n${rateLimit ? `- Rate limit: ${rateLimit.split('\n')[0]}\n` : ''}`,
    );
  }
  if (!ok) process.exitCode = 1;
}

if (isMain(import.meta.url))
  main().catch((e: unknown) => {
    console.error(`Deploy failed: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
