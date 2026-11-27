import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { logoDataUri } from '@war-machines/shared';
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
