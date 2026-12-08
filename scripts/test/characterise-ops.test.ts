/**
 * Spec 011 (adopt radio-kit), FR-009: what War Machines' tooling generates for fixed, synthetic
 * inputs, captured at 048f1ea before the tools move onto the kit (stage 3), and unchanged after.
 * The Wrangler configurations (production, production with a custom domain and account, the
 * deploy dry run's, development) and the installation-id and custom-domain rules.
 *
 * Snapshots live in __characterisation__/ops/. They are written on the first run and compared
 * afterwards; a change needs a reason in specs/011-adopt-radio-kit, never an update by hand.
 */
import { describe, expect, it } from 'vitest';
import { isValidCustomDomain, isValidInstallationId, LOCAL_DB_ID, renderWranglerConfig } from '../lib/manifest.js';

const SNAP = (name: string) => `./__characterisation__/ops/${name}`;
const BASE = {
  workerName: 'wm-example-club',
  databaseName: 'wm-example-club-db',
  databaseId: '00000000-0000-0000-0000-000000000000', // the portability check's placeholder UUID
  installationId: 'wm-example-club',
  appVersion: '1.0.0',
  buildId: '42-abcdef0',
  buildTime: '2027-03-01T12:00:00.000Z',
} as const;

describe('tool outputs at 048f1ea (spec 011 FR-009)', () => {
  it('production configuration', async () => {
    await expect(renderWranglerConfig({ ...BASE, environment: 'production' })).toMatchFileSnapshot(SNAP('wrangler.production.jsonc'));
  });

  // Recaptured for spec 011 D15: the account id must be 32 hex characters; the snapshot shows it as a
  // placeholder so the portability check passes on this tracked file.
  it('production configuration with an account and a custom domain', async () => {
    const account = '0123456789abcdef0123456789abcdef';
    await expect(
      renderWranglerConfig({ ...BASE, environment: 'production', accountId: account, customDomain: 'warmachines.example.org' }).replace(
        account,
        '{{ACCOUNT_ID}}',
      ),
    ).toMatchFileSnapshot(SNAP('wrangler.production-domain.jsonc'));
  });

  it('workers.dev stays on by default and is turned off on request (deploy, with a custom domain)', () => {
    expect(renderWranglerConfig({ ...BASE, environment: 'production' })).toContain('"workers_dev": true,');
    const off = renderWranglerConfig({ ...BASE, environment: 'production', customDomain: 'warmachines.example.org', workersDev: false });
    expect(off).toContain('"workers_dev": false,');
    expect(off).toContain('"pattern": "warmachines.example.org", "custom_domain": true');
  });

  it("the deploy dry run's configuration", async () => {
    await expect(renderWranglerConfig({ ...BASE, databaseId: LOCAL_DB_ID, environment: 'production' })).toMatchFileSnapshot(SNAP('wrangler.dryrun.jsonc'));
  });

  it('development configuration', async () => {
    await expect(
      renderWranglerConfig({ ...BASE, databaseId: LOCAL_DB_ID, environment: 'development', devAllowedOrigins: 'http://localhost:5173' }),
    ).toMatchFileSnapshot(SNAP('wrangler.development.jsonc'));
  });

  it('installation-id and custom-domain rules', async () => {
    const ids = ['wm-example-club', 'WM-Example', 'a', 'wm_club', 'wm-' + 'x'.repeat(60), '-wm', 'wm-club-2027'];
    const hosts = ['warmachines.example.org', 'example', 'https://x.org', 'a.b.c.org', '*.example.org', 'x.org:443', 'UPPER.example.org'];
    const rules = { ids: ids.map((id) => [id, isValidInstallationId(id)]), hosts: hosts.map((h) => [h, isValidCustomDomain(h)]) };
    await expect(JSON.stringify(rules, null, 2) + '\n').toMatchFileSnapshot(SNAP('rules.json'));
  });

  it('a value that would break the configuration is refused', () => {
    expect(() => renderWranglerConfig({ ...BASE, environment: 'production', workerName: 'bad name"' })).toThrow(/Unsafe value/);
  });
});
