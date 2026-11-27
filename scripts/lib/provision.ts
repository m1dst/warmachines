/** Provisioning steps shared by `npm run setup` (interactive) and `npm run deploy` (CI). */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { GameRules } from '@war-machines/shared';
import { randomHex } from '@war-machines/shared';
import { DEFAULT_RULES, FLEET_PRESETS, generateFleet, validateRules } from '@war-machines/game-engine';
import { D1, SqlLiteral, sql } from './d1.js';
import { deployWorker, secretNames } from './cloudflare.js';
import { PROD_CONFIG, packageVersion, renderWranglerConfig, writeConfig } from './manifest.js';
import { run } from './wrangler.js';

export interface ClubChoices {
  clubName: string;
  registrationMode: 'open' | 'allowlist' | 'closed';
  leaderboardVisibility: 'public' | 'members';
  qsoAllowance: number;
  fleetPreset: string;
}

export function buildId(): string {
  const sha =
    (process.env.WM_BUILD_ID || undefined)?.slice(0, 7) ??
    process.env.GITHUB_SHA?.slice(0, 7) ??
    (() => {
      try {
        return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
      } catch {
        return 'nogit';
      }
    })();
  return `${sha}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`;
}

export function rulesFromChoices(c: Pick<ClubChoices, 'qsoAllowance' | 'fleetPreset'>): GameRules {
  const fleet = FLEET_PRESETS[c.fleetPreset];
  if (!fleet) throw new Error(`Unknown fleet preset "${c.fleetPreset}". Choose one of: ${Object.keys(FLEET_PRESETS).join(', ')}`);
  const rules: GameRules = { ...DEFAULT_RULES, qsoAllowance: c.qsoAllowance, fleet };
  validateRules(rules);
  generateFleet('setup-feasibility-check', rules); // throws FLEET_PLACEMENT_IMPOSSIBLE if the mask cannot hold the fleet
  return rules;
}

/**
 * Settings seed. `INSERT OR IGNORE` keeps existing club settings on re-runs; `update` switches
 * to upserts for an explicit reconfiguration. Rules only affect games created afterwards.
 */
export function settingsSeedSql(c: ClubChoices, now: number, update: boolean): string[] {
  const verb = update ? 'INSERT OR REPLACE' : 'INSERT OR IGNORE';
  const rows: [string, unknown][] = [
    ['club.name', c.clubName],
    ['registration.mode', c.registrationMode],
    ['leaderboard.visibility', c.leaderboardVisibility],
    ['game.defaultRules', rulesFromChoices(c)],
    ['retention.qsoMonths', 24],
  ];
  return rows.map(([k, v]) => sql`${new SqlLiteral(verb)} INTO settings (key, value_json, updated_at) VALUES (${k}, ${JSON.stringify(v)}, ${now})`);
}

export function writeProductionConfig(o: {
  workerName: string;
  databaseName: string;
  databaseId: string;
  accountId?: string;
  installationId: string;
  customDomain?: string;
}): string {
  writeConfig(
    PROD_CONFIG,
    renderWranglerConfig({
      workerName: o.workerName,
      databaseName: o.databaseName,
      databaseId: o.databaseId,
      accountId: o.accountId,
      customDomain: o.customDomain,
      environment: 'production',
      installationId: o.installationId,
      appVersion: packageVersion(),
      buildId: buildId(),
    }),
  );
  return PROD_CONFIG;
}

/** Returns secrets to upload with the deploy (only those missing on the Worker). */
export async function missingSecrets(config: string): Promise<Record<string, string>> {
  const existing = await secretNames(config);
  const out: Record<string, string> = {};
  if (!existing || !existing.includes('IP_HASH_SALT')) out.IP_HASH_SALT = randomHex(32);
  return out;
}

export async function applyRemoteMigrations(config: string): Promise<string> {
  return new D1({ target: 'remote', config }).applyMigrations();
}

export async function buildFrontend(): Promise<void> {
  await run(process.execPath, [join('node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', join('apps', 'web', 'vite.config.ts')], { inherit: true });
}

export async function deploy(config: string): Promise<{ url: string | null; uploadedSecrets: string[] }> {
  const secrets = await missingSecrets(config);
  const { url } = await deployWorker({ config, secrets, message: `War Machines ${packageVersion()} (${buildId()})` });
  return { url, uploadedSecrets: Object.keys(secrets) };
}
