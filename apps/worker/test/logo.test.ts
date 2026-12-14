import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { expandModeChoice, logoDataUri } from '@war-machines/shared';
import { DEFAULT_RULES } from '@war-machines/game-engine';
import { clearSettingsCache } from '../src/services/settings.js';
import { Client } from './helpers.js';

// A PNG signature plus a few bytes is enough: the server only sniffs and re-validates the type.
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);

async function storeLogo(valueJson: string, updatedAt = 1764000000): Promise<void> {
  await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('club.logo', ?1, ?2)").bind(valueJson, updatedAt).run();
  clearSettingsCache();
}

describe('club logo', () => {
  it('is absent by default: config has no URL and the endpoint is 404', async () => {
    clearSettingsCache();
    const c = new Client();
    expect((await c.json(await c.get('/config'))).clubLogoUrl).toBeNull();
    expect((await c.get('/club/logo')).status).toBe(404);
  });

  it('serves a stored logo with its type, security headers and a versioned, cacheable URL', async () => {
    await storeLogo(JSON.stringify(logoDataUri('image/png', PNG)), 1764000123);
    const c = new Client();
    const cfg = await c.json(await c.get('/config'));
    expect(cfg.clubLogoUrl).toBe('/api/v1/club/logo?v=1764000123');
    expect(cfg.clubUrl).toBeNull();
    await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('club.url', ?1, 0)").bind(JSON.stringify('https://www.sdarc.net')).run();
    await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('club.name', ?1, 0)").bind(JSON.stringify('SDARC')).run();
    clearSettingsCache();
    expect((await c.json(await c.get('/config'))).clubUrl).toBe('https://www.sdarc.net');

    const res = await c.get('/club/logo?v=1764000123');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(res.headers.get('Cache-Control')).toContain('immutable');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);

    const unversioned = await c.get('/club/logo');
    expect(unversioned.headers.get('Cache-Control')).toBe('public, max-age=300');
  });

  it('refuses to serve a stored value that is not a valid raster image', async () => {
    const svg = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')}`;
    await storeLogo(JSON.stringify(svg));
    expect((await new Client().get('/club/logo')).status).toBe(404);
  });

  it('refuses a data URI whose declared type does not match its bytes', async () => {
    await storeLogo(JSON.stringify(logoDataUri('image/png', PNG).replace('image/png', 'image/jpeg')));
    expect((await new Client().get('/club/logo')).status).toBe(404);
  });
});

describe('rules changes in game details', () => {
  it('lists audited counting-rule changes, oldest first, without the organiser note', async () => {
    const c = new Client();
    expect((await c.json(await c.get('/games/current'))).rulesChanges).toEqual([]);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (?1, 'organiser', 'game.set_modes', '2026-11', ?2)").bind(
        1795766400,
        JSON.stringify({ from: null, to: 'all', previousRulesHash: 'a', rulesHash: 'b', note: 'private reason' }),
      ),
      env.DB.prepare("INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (?1, 'organiser', 'game.set_locator_rule', '2026-11', ?2)").bind(
        1795770000,
        JSON.stringify({ from: null, to: true }),
      ),
      env.DB.prepare("INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (?1, 'organiser', 'game.set_modes', '2026-10', ?2)").bind(
        1795766400,
        JSON.stringify({ from: null, to: ['FT8'] }),
      ),
      // Before November started: it set the month's rules, so it is not announced.
      env.DB.prepare("INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (?1, 'organiser', 'game.set_modes', '2026-11', ?2)").bind(
        1793318400,
        JSON.stringify({ from: 'all', to: ['FT8'] }),
      ),
    ]);
    const body = await c.json(await c.get('/games/2026-11'));
    expect(body.rulesChanges).toEqual([
      { at: '2026-11-27T08:00:00Z', rule: 'modes', from: null, to: 'all' },
      { at: '2026-11-27T09:00:00Z', rule: 'locatorRequired', from: null, to: true },
    ]);
    expect(JSON.stringify(body)).not.toContain('private reason');
  });

  it('passes mode groups through: the choice in the rules and group tokens in the history (spec 019)', async () => {
    const rules = { ...DEFAULT_RULES, ...expandModeChoice(['phone', 'FT8']) };
    await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('game.defaultRules', ?1, 0)").bind(JSON.stringify(rules)).run();
    clearSettingsCache();
    const c = new Client();
    const game = await c.json(await c.get('/games/current'));
    expect(game.rules).toMatchObject({ modeChoice: ['phone', 'FT8'], modes: rules.modes });
    await env.DB.prepare("INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (?1, 'organiser', 'game.set_modes', '2026-11', ?2)")
      .bind(1795766400, JSON.stringify({ from: ['SSB'], to: ['phone'], fromModes: ['SSB'], toModes: expandModeChoice(['phone']).modes }))
      .run();
    const body = await c.json(await c.get('/games/2026-11'));
    expect(body.rulesChanges).toEqual([
      { at: '2026-11-27T08:00:00Z', rule: 'modes', from: ['SSB'], to: ['phone'], fromModes: ['SSB'], toModes: expandModeChoice(['phone']).modes },
    ]);
    clearSettingsCache();
  });
});
