/** Who reaches the organiser area, and adding and removing organisers (spec 020, US1; SC-2005 to SC-2007). */
import { SELF, env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { OrganiserList } from '@war-machines/shared';
import { router } from '../src/routes/index.js';
import { Client, NOV_15, ORIGIN, expectUnknownAddress, loadedPlayer, makeOrganiser, register } from './helpers.js';

const ROUTES = router.list().filter((r) => r.split(' ')[1]!.startsWith('/organiser'));
const PATHS = [...new Set(ROUTES.map((r) => r.split(' ')[1]!.replace(':id', '1')))];
const ONE = 'the committee agreed';

const auditActions = async () =>
  (
    await env.DB.prepare("SELECT actor, action, subject, details_json FROM audit_log WHERE action LIKE 'organiser.%' ORDER BY id").all<{
      actor: string;
      action: string;
      subject: string;
      details_json: string;
    }>()
  ).results.map((r) => ({ ...r, details_json: JSON.parse(r.details_json) as unknown }));
const roles = async () =>
  (await env.DB.prepare('SELECT player_id FROM organisers ORDER BY player_id').all<{ player_id: number }>()).results.map((r) => r.player_id);
const activeRoles = async () =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM organisers o JOIN players p ON p.id = o.player_id WHERE p.status = 'active'").first<{ n: number }>())!.n;
const idOf = async (callsign: string) => (await env.DB.prepare('SELECT id FROM players WHERE callsign = ?1').bind(callsign).first<{ id: number }>())!.id;
const setStatus = (id: number, status: string) => env.DB.prepare('UPDATE players SET status = ?2 WHERE id = ?1').bind(id, status).run();

/** An organiser signed in, with their id and key. */
async function organiser(callsign: string) {
  const { client, accessKey } = await register(callsign);
  return { client, accessKey, id: await makeOrganiser(callsign) };
}
const reasonOf = async (res: Response) => {
  const body = (await res.json()) as { error: { code: string; details?: { reason?: string } } };
  return `${res.status} ${body.error.code}${body.error.details?.reason ? ` ${body.error.details.reason}` : ''}`;
};

describe('the organiser area exists only for active organisers (FR-2005, SC-2005)', () => {
  it('offers only the addresses in the contract, so no command-line job has one (FR-2023)', () => {
    const contract = [
      'GET /organiser/dashboard',
      'GET /organiser/accounts',
      'GET /organiser/accounts/:id',
      'POST /organiser/accounts/:id/recovery-code',
      'POST /organiser/accounts/:id/suspend',
      'POST /organiser/accounts/:id/handicap',
      'POST /organiser/accounts/:id/delete',
      'POST /organiser/accounts/:id/restore',
      'POST /organiser/accounts/:id/sign-out',
      'GET /organiser/organisers',
      'POST /organiser/organisers',
      'POST /organiser/organisers/:id/remove',
    ];
    expect([...ROUTES].sort()).toEqual([...contract].sort());
  });

  async function personas(): Promise<Record<string, Client>> {
    const player = await register('M0PLY');
    const expired = await organiser('M0EXP');
    expired.client.now = NOV_15 + 400 * 86_400;
    const suspended = await organiser('M0SUS');
    await setStatus(suspended.id, 'suspended');
    const former = await organiser('M0FRM');
    await env.DB.prepare('DELETE FROM organisers WHERE player_id = ?1').bind(former.id).run();
    return { visitor: new Client(), player: player.client, expired: expired.client, suspended: suspended.client, former: former.client };
  }

  it('answers everyone else exactly as an unknown address does, for every path and method', async () => {
    const paths = [...PATHS, '/organiser', '/organiser/', '/organiser/nothing', '/organiser/accounts/0/suspend'];
    for (const [who, client] of Object.entries(await personas())) {
      for (const path of paths)
        for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'PROPFIND']) {
          const res = await client.request(method, path);
          await expectUnknownAddress(res, method).catch((e: unknown) => {
            throw new Error(`${who} ${method} ${path}: ${String(e)}`);
          });
        }
    }
  }, 60_000);

  it('does so before looking at the origin, the body or its type', async () => {
    for (const [who, client] of Object.entries(await personas()))
      for (const path of PATHS) {
        await expectUnknownAddress(await client.post(path, {}, { Origin: 'https://evil.example' }), 'POST');
        await expectUnknownAddress(await client.post(path, '{not json'), 'POST');
        await expectUnknownAddress(await client.post(path, 'a=1', { 'Content-Type': 'text/plain' }), 'POST');
        const bare = await SELF.fetch(`${ORIGIN}/api/v1${path}`, {
          method: 'POST',
          headers: { 'X-WM-Test-Now': String(client.now), ...(client.cookie ? { Cookie: client.cookie } : {}) },
        });
        expect(bare.status, `${who} ${path}`).toBe(404);
        await expectUnknownAddress(bare, 'POST');
      }
  }, 60_000);

  it('gives organisers the same answer for a wrong method or an unknown path', async () => {
    const { client } = await organiser('M0ORG');
    await expectUnknownAddress(await client.request('PUT', '/organiser/organisers'), 'PUT');
    await expectUnknownAddress(await client.get('/organiser/nothing'));
    expect((await client.get('/organiser/organisers')).status).toBe(200);
    expect((await client.request('HEAD', '/organiser/organisers')).status).toBe(200);
  });

  it('keeps answering 405 outside the area', async () => {
    expect((await new Client().request('DELETE', '/health')).status).toBe(405);
  });

  it('tells nobody else who the organisers are (FR-2006)', async () => {
    const { client } = await organiser('M0ORG');
    const other = await register('M0OTH');
    for (const path of ['/config', '/games/current', '/games/2026-11/leaderboard', '/games', '/auth/me', '/me/games/2026-11', '/me/export']) {
      for (const c of [new Client(), other.client]) expect(await (await c.get(path)).text(), path).not.toMatch(/organiser"/i);
    }
    expect((await client.json(await client.get('/auth/me'))).principal.organiser).toBe(true);
  });
});

describe('/auth/me', () => {
  it('says organiser only to active organisers', async () => {
    const { client, id } = await organiser('M0ORG');
    const me = async () => (await client.json(await client.get('/auth/me'))).principal;
    expect((await me()).organiser).toBe(true);
    await setStatus(id, 'suspended');
    expect(await me()).not.toHaveProperty('organiser');
    await setStatus(id, 'active');
    await env.DB.prepare('DELETE FROM organisers').run();
    expect(await me()).not.toHaveProperty('organiser');
  });
});

describe('adding organisers', () => {
  const add = (o: { client: Client; accessKey: string }, body: Record<string, unknown>) =>
    o.client.post('/organiser/organisers', { reason: ONE, currentAccessKey: o.accessKey, ...body });

  it('adds a registered member, with one audit entry, and their next request works', async () => {
    const me = await organiser('M0ORG');
    const member = await register('M0MEM');
    await expectUnknownAddress(await member.client.get('/organiser/organisers'));
    const res = await add(me, { callsign: ' m0mem ', reason: `  ${ONE} ` });
    expect(res.status).toBe(200);
    const list = (await res.json()) as OrganiserList;
    const id = await idOf('M0MEM');
    expect(list.organisers).toEqual([
      { id, callsign: 'M0MEM', status: 'active', grantedAt: '2026-11-15T12:00:00Z', grantedBy: 'M0ORG', isSelf: false },
      { id: me.id, callsign: 'M0ORG', status: 'active', grantedAt: '2026-11-15T12:00:00Z', grantedBy: 'Command line', isSelf: true },
    ]);
    expect(list.canStepDown).toBe(true);
    expect(await auditActions()).toEqual([
      { actor: `organiser:${me.id}`, action: 'organiser.granted', subject: 'M0MEM', details_json: { playerId: id, note: ONE } },
    ]);
    expect((await member.client.get('/organiser/organisers')).status).toBe(200);
  });

  it('needs a reason of 1 to 300 characters on one line', async () => {
    const me = await organiser('M0ORG');
    await register('M0MEM');
    for (const reason of [undefined, '', '   ', 7, 'x'.repeat(301), 'two\nlines'])
      expect(await reasonOf(await add(me, { callsign: 'M0MEM', reason }))).toBe('400 VALIDATION_FAILED');
    expect(await roles()).toEqual([me.id]);
    expect((await add(me, { callsign: 'M0MEM', reason: 'x'.repeat(300) })).status).toBe(200);
  });

  it('needs the organiser’s own key; wrong ones count as failed sign-ins and change nothing (SC-2006)', async () => {
    const me = await organiser('M0ORG');
    const member = await register('M0MEM');
    expect(await reasonOf(await add(me, { callsign: 'M0MEM', currentAccessKey: undefined }))).toBe('400 VALIDATION_FAILED');
    for (let i = 0; i < 10; i++)
      expect(await reasonOf(await add(me, { callsign: 'M0MEM', currentAccessKey: member.accessKey }))).toBe('401 INVALID_CREDENTIALS');
    expect(await reasonOf(await add(me, { callsign: 'M0MEM', currentAccessKey: 'nonsense' }))).toBe('429 RATE_LIMITED');
    // The sign-in page shares the count: a wrong key there is refused for the same reason.
    expect((await new Client().post('/auth/login', { callsign: 'M0ORG', accessKey: member.accessKey })).status).toBe(429);
    expect(await roles()).toEqual([me.id]);
    expect(await auditActions()).toEqual([]);
  });

  it('refuses, with the reason, whoever cannot be one, without using up a key attempt', async () => {
    const me = await organiser('M0ORG');
    await loadedPlayer('M0LDD');
    await register('M0SUS');
    await setStatus(await idOf('M0SUS'), 'suspended');
    await register('M0DEL');
    await env.DB.prepare("UPDATE players SET status = 'deleted', callsign = 'DELETED-1' WHERE callsign = 'M0DEL'").run();
    const refused = { M0NOB: 'not_registered', M0DEL: 'not_registered', M0SUS: 'not_active', M0LDD: 'no_key', M0ORG: 'already_organiser' };
    for (const [callsign, reason] of Object.entries(refused))
      expect(await reasonOf(await add(me, { callsign, currentAccessKey: 'wrong' })), callsign).toBe(`409 ORGANISER_REFUSED ${reason}`);
    expect(await auditActions()).toEqual([]);
  });

  it('refuses another origin, and the 61st change in an hour', async () => {
    const me = await organiser('M0ORG');
    expect(await reasonOf(await me.client.post('/organiser/organisers', {}, { Origin: 'https://evil.example' }))).toBe('403 CSRF_REJECTED');
    for (let i = 0; i < 60; i++) expect((await me.client.post('/organiser/organisers', {})).status).toBe(400);
    expect(await reasonOf(await me.client.post('/organiser/organisers', {}))).toBe('429 RATE_LIMITED');
  });
});

describe('removing organisers', () => {
  const remove = (client: Client, id: number, reason: string = ONE) => client.post(`/organiser/organisers/${id}/remove`, { reason });

  it('ends access on the next request and leaves the member signed in', async () => {
    const [a, b] = [await organiser('M0AAA'), await organiser('M0BBB')];
    const res = await remove(a.client, b.id);
    expect(((await res.json()) as OrganiserList).organisers.map((o) => o.callsign)).toEqual(['M0AAA']);
    await expectUnknownAddress(await b.client.get('/organiser/organisers'));
    const me = await b.client.json(await b.client.get('/auth/me'));
    expect(me.authenticated).toBe(true);
    expect(me.principal).not.toHaveProperty('organiser');
    expect(await auditActions()).toEqual([
      { actor: `organiser:${a.id}`, action: 'organiser.removed', subject: 'M0BBB', details_json: { playerId: b.id, note: ONE } },
    ]);
    expect(await reasonOf(await remove(a.client, b.id))).toBe('409 ORGANISER_REFUSED not_organiser');
    for (const id of ['999999', '0', 'abc', '1e3']) expect((await remove(a.client, id as unknown as number)).status, id).toBe(404);
  });

  it('lets an organiser give up their own role, but never the last active one', async () => {
    const [a, b] = [await organiser('M0AAA'), await organiser('M0BBB')];
    await setStatus(b.id, 'suspended');
    expect(((await (await a.client.get('/organiser/organisers')).json()) as OrganiserList).canStepDown).toBe(false);
    expect(await reasonOf(await remove(a.client, a.id))).toBe('409 ORGANISER_REFUSED last_organiser');
    await setStatus(b.id, 'active');
    const res = await remove(a.client, a.id);
    expect(await res.json()).toEqual({ organisers: null });
    expect(await reasonOf(await remove(b.client, b.id))).toBe('409 ORGANISER_REFUSED last_organiser');
    expect(await roles()).toEqual([b.id]);
  });

  it('keeps at least one when two act at the same moment (SC-2007)', async () => {
    for (let i = 0; i < 5; i++) {
      const [a, b] = [await organiser(`M${i}AAA`), await organiser(`M${i}BBB`)];
      const others = await Promise.all([remove(a.client, b.id), remove(b.client, a.id)]);
      expect(others.map((r) => r.status).sort()).toEqual([200, 404]);
      expect(await activeRoles()).toBe(1);
      await env.DB.prepare('DELETE FROM organisers').run();
      await Promise.all([makeOrganiser(`M${i}AAA`), makeOrganiser(`M${i}BBB`)]);
      const own = await Promise.all([remove(a.client, a.id), remove(b.client, b.id)]);
      expect(own.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await activeRoles()).toBe(1);
      await env.DB.prepare('DELETE FROM organisers').run();
    }
  });

  it('shows who added someone, also after that organiser was deleted', async () => {
    const [a, b] = [await organiser('M0AAA'), await organiser('M0BBB')];
    await env.DB.prepare('UPDATE organisers SET granted_by = ?2 WHERE player_id = ?1').bind(a.id, `organiser:${b.id}`).run();
    const by = async () => ((await (await a.client.get('/organiser/organisers')).json()) as OrganiserList).organisers.find((o) => o.isSelf)!.grantedBy;
    expect(await by()).toBe('M0BBB');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM organisers WHERE player_id = ?1').bind(b.id),
      env.DB.prepare("UPDATE players SET status = 'deleted', callsign = 'DELETED-9' WHERE id = ?1").bind(b.id),
    ]);
    expect(await by()).toBe('Deleted player');
  });
});
