import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearSettingsCache } from '../src/services/settings.js';
import { summarisePskReporterXml } from '../src/services/activity.js';
import { Client, NOV_15 } from './helpers.js';

// Synthetic PSKReporter response in the documented shape (no real reports).
const rr = (sender: string, senderLoc: string, receiverLoc: string, at: number, freq = '14075000', mode = 'FT8') =>
  `<receptionReport receiverCallsign="RX${at}" receiverLocator="${receiverLoc}" senderCallsign="${sender}" senderLocator="${senderLoc}" frequency="${freq}" flowStartSeconds="${at}" mode="${mode}" isSender="1" />`;
const XML = `<?xml version="1.0"?>
<receptionReports>
  <lastSequenceNumber value="1"/>
  ${rr('DL1AAA', 'JO31mb', 'FN30eu', NOV_15 - 600)}
  ${rr('DL1AAA', 'JO31mb', 'IO91aa', NOV_15 - 120, '7074000')}
  ${rr('DL2BBB', 'JO31ab', 'JO40', NOV_15 - 300, '3573000', 'FT4')}
  ${rr('W1XYZ', 'FN31', 'JO31cc', NOV_15 - 60)}
</receptionReports>`;

describe('PSKReporter summary', () => {
  it('counts distinct stations transmitting from the square, newest first, with band and mode', () => {
    const s = summarisePskReporterXml(XML, 'JO31');
    expect(s.stations).toBe(2); // W1XYZ is only a receiver report heard in JO31, not transmitting from it
    expect(s.recent).toEqual([
      { callsign: 'DL1AAA', band: '40m', mode: 'FT8', lastHeard: new Date((NOV_15 - 120) * 1000).toISOString().replace('.000', '') },
      { callsign: 'DL2BBB', band: '80m', mode: 'FT4', lastHeard: new Date((NOV_15 - 300) * 1000).toISOString().replace('.000', '') },
    ]);
  });

  it('ignores malformed reports', () => {
    expect(summarisePskReporterXml('<receptionReport senderCallsign="<script>" senderLocator="JO31" flowStartSeconds="x" />', 'JO31').stations).toBe(0);
  });
});

describe('GET /activity/:square', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearSettingsCache();
  });

  const stubUpstream = (impl: () => Promise<Response>) => vi.spyOn(globalThis, 'fetch').mockImplementation(impl as typeof fetch);

  it('fetches once, then serves the shared cache; sends only the square (and contact if set)', async () => {
    await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('pskreporter.contact', ?1, 0)")
      .bind(JSON.stringify('club@example.org'))
      .run();
    clearSettingsCache();
    const spy = stubUpstream(async () => new Response(XML, { status: 200 }));
    const c = new Client();
    const first = await c.json(await c.get('/activity/jo31'));
    expect(first).toMatchObject({ square: 'JO31', available: true, stale: false, stations: 2, source: 'PSKReporter', windowMinutes: 60 });
    const url = new URL(String(spy.mock.calls[0]![0]));
    expect(url.hostname).toBe('retrieve.pskreporter.info');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      callsign: 'JO31',
      modify: 'grid',
      flowStartSeconds: '-3600',
      rronly: '1',
      rptlimit: '500',
      appcontact: 'club@example.org',
    });
    await c.get('/activity/JO31');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('serves an older cached result when PSKReporter is down, and says so', async () => {
    await env.DB.prepare('INSERT INTO activity_cache (square, fetched_at, summary_json) VALUES (?1, ?2, ?3)')
      .bind('JO40', NOV_15 - 30 * 60, JSON.stringify({ stations: 3, recent: [] }))
      .run();
    stubUpstream(async () => new Response('busy', { status: 503 }));
    expect((await new Client().json(await new Client().get('/activity/JN45'))).reason).toBe('PSKReporter returned HTTP 503');
    const body = await new Client().json(await new Client().get('/activity/JO40'));
    expect(body).toMatchObject({ available: true, stale: true, stations: 3 });
  });

  it('backs off for everyone after PSKReporter says 429, honouring Retry-After', async () => {
    const spy = stubUpstream(async () => new Response('slow down', { status: 429, headers: { 'Retry-After': '1800' } }));
    const c = new Client();
    expect((await c.json(await c.get('/activity/JO22'))).reason).toBe('PSKReporter returned HTTP 429');
    const later = await c.json(await c.get('/activity/JN45'));
    expect(later).toMatchObject({ available: false });
    expect(later.reason).toBe('PSKReporter asked us to slow down; trying again after 12:30 UTC'); // 12:00 + Retry-After 30 min
    expect(spy).toHaveBeenCalledTimes(1);
    const until = await env.DB.prepare("SELECT fetched_at FROM activity_cache WHERE square = '----'").first<{ fetched_at: number }>();
    expect(until!.fetched_at).toBe(NOV_15 + 1800);
  });

  it('reports unavailable when PSKReporter is down and nothing recent is cached', async () => {
    stubUpstream(async () => {
      throw new Error('network');
    });
    const res = await new Client().get('/activity/JN58');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toMatchObject({ available: false, reason: 'could not connect to PSKReporter', stations: 0, recent: [] });
  });

  it('refuses squares off the board, malformed squares, and requests when switched off', async () => {
    const spy = stubUpstream(async () => new Response(XML));
    const c = new Client();
    expect((await c.get('/activity/FN31')).status).toBe(404);
    expect((await c.get('/activity/JO3')).status).toBe(400);
    await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('activity.pskreporter', 'false', 0)").run();
    clearSettingsCache();
    expect((await c.get('/activity/JO31')).status).toBe(404);
    expect((await c.json(await c.get('/config'))).activityEnabled).toBe(false);
    expect((await c.json(await c.get('/config'))).liveActivityEnabled).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });
});
