/** The account rules the command line and the organiser area share (spec 020, FR-2015, FR-2016, FR-2024). */
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import type { OrganiserAccount, OrganiserAccountList, OrganiserDashboard, RecoveryCodeResponse } from '@war-machines/shared';
import {
  deleteAccount,
  guardedBatch,
  issueRecoveryCode,
  restoreAccount,
  setFogHandicap,
  signOutEverywhere,
  suspendAccount,
  type Actor,
} from '../src/accounts/actions.js';
import { accountHistory, recentActions } from '../src/accounts/history.js';
import { handleApi } from '../src/index.js';
import { requireOwnKey } from '../src/auth/current-key.js';
import { LIMITS } from '../src/auth/guards.js';
import type { RequestContext } from '../src/http/router.js';
import { Client, NOV_15, ORIGIN, expectUnknownAddress, importBody, loadedPlayer, makeOrganiser, qso, register, setHandicap } from './helpers.js';

const CLI: Actor = { kind: 'cli' };
const site = (playerId: number): Actor => ({ kind: 'site', playerId });
const idOf = async (callsign: string) => (await env.DB.prepare('SELECT id FROM players WHERE callsign = ?1').bind(callsign).first<{ id: number }>())!.id;
const player = (id: number) => env.DB.prepare('SELECT * FROM players WHERE id = ?1').bind(id).first<Record<string, unknown>>();
async function auditLog() {
  const { results } = await env.DB.prepare("SELECT actor, action, subject, details_json FROM audit_log WHERE actor LIKE 'organiser%' ORDER BY id").all<{
    actor: string;
    action: string;
    subject: string;
    details_json: string;
  }>();
  return results.map(({ details_json, ...r }) => ({ ...r, details: JSON.parse(details_json) as Record<string, unknown> }));
}

describe('guarded change', () => {
  const entry = { now: NOV_15, actor: CLI, action: 'test.change', subject: 'M0GRD', details: { a: 1 } };
  const change = (id: number) => env.DB.prepare("UPDATE players SET display_name = 'changed' WHERE id = ?1").bind(id);

  it('writes the change and exactly one audit entry when the condition holds', async () => {
    const id = await loadedPlayer('M0GRD');
    const condition = { text: "EXISTS (SELECT 1 FROM players WHERE id = ? AND status = 'active')", params: [id] };
    expect(await guardedBatch(env.DB, { ...entry, condition }, [change(id)])).toBe(true);
    expect((await player(id))!.display_name).toBe('changed');
    expect(await auditLog()).toEqual([{ actor: 'organiser', action: 'test.change', subject: 'M0GRD', details: { a: 1 } }]);
  });

  it('changes and records nothing when the condition does not hold', async () => {
    const id = await loadedPlayer('M0GRD');
    const condition = { text: "EXISTS (SELECT 1 FROM players WHERE id = ? AND status = 'suspended')", params: [id] };
    expect(await guardedBatch(env.DB, { ...entry, condition }, [change(id)])).toBe(false);
    expect((await player(id))!.display_name).toBeNull();
    expect(await auditLog()).toEqual([]);
  });

  it('leaves no entry when a later statement fails, and passes that error on', async () => {
    const id = await loadedPlayer('M0GRD');
    const broken = env.DB.prepare("UPDATE players SET status = 'nonsense' WHERE id = ?1").bind(id);
    await expect(guardedBatch(env.DB, { ...entry, condition: { text: '1', params: [] } }, [change(id), broken])).rejects.toThrow(/CHECK constraint/);
    expect((await player(id))!.display_name).toBeNull();
    expect(await auditLog()).toEqual([]);
  });
});

describe('site rules', () => {
  async function setup() {
    await register('M0ORG');
    const organiser = await makeOrganiser('M0ORG');
    const member = await register('M0MEM');
    return { organiser, member, id: await idOf('M0MEM'), base: { now: NOV_15, actor: site(organiser), reason: 'a reason' } };
  }

  it('records the organiser by id, with the reason', async () => {
    const { organiser, id, base } = await setup();
    expect(await suspendAccount(env.DB, id, base)).toEqual({ result: 'changed', sessionsRevoked: 1 });
    expect(await auditLog()).toEqual([
      { actor: `organiser:${organiser}`, action: 'player.suspended', subject: 'M0MEM', details: { playerId: id, sessionsRevoked: 1, note: 'a reason' } },
    ]);
  });

  it('refuses every action on the organiser’s own account', async () => {
    const { organiser, base } = await setup();
    const before = await player(organiser);
    for (const act of [suspendAccount, restoreAccount, signOutEverywhere, issueRecoveryCode, deleteAccount])
      expect(await act(env.DB, organiser, base), act.name).toEqual({ result: 'refused', reason: 'self' });
    expect(await setFogHandicap(env.DB, organiser, 'fog', base)).toEqual({ result: 'refused', reason: 'self' });
    expect(await player(organiser)).toEqual(before);
    expect(await auditLog()).toEqual([]);
  });

  it('protects other organisers, but allows restoring them and changing their handicap', async () => {
    const { id, base } = await setup();
    await makeOrganiser('M0MEM');
    for (const act of [suspendAccount, signOutEverywhere, issueRecoveryCode, deleteAccount])
      expect(await act(env.DB, id, base), act.name).toEqual({ result: 'refused', reason: 'target_organiser' });
    expect(await setFogHandicap(env.DB, id, 'thick', base)).toEqual({ result: 'changed', from: null, to: 'thick' });
    expect((await suspendAccount(env.DB, id, { now: NOV_15, actor: CLI })).result).toBe('changed'); // the command line may
    expect(await restoreAccount(env.DB, id, base)).toEqual({ result: 'changed' });
  });

  it('changes nothing once the organiser has lost the role or is suspended', async () => {
    const { organiser, id, base } = await setup();
    await env.DB.prepare("UPDATE players SET status = 'suspended' WHERE id = ?1").bind(organiser).run();
    expect(await suspendAccount(env.DB, id, base)).toEqual({ result: 'refused', reason: 'actor' });
    await env.DB.batch([env.DB.prepare("UPDATE players SET status = 'active' WHERE id = ?1").bind(organiser), env.DB.prepare('DELETE FROM organisers')]);
    expect(await deleteAccount(env.DB, id, base)).toEqual({ result: 'refused', reason: 'actor' });
    expect((await player(id))!.status).toBe('active');
    expect(await auditLog()).toEqual([]);
  });

  it('says so and records nothing when nothing would change', async () => {
    const { id, base } = await setup();
    expect((await signOutEverywhere(env.DB, id, base)).result).toBe('changed');
    expect(await signOutEverywhere(env.DB, id, base)).toEqual({ result: 'unchanged' });
    expect(await setFogHandicap(env.DB, id, null, base)).toEqual({ result: 'unchanged', from: null, to: null });
    expect((await suspendAccount(env.DB, id, base)).result).toBe('changed');
    expect(await suspendAccount(env.DB, id, base)).toEqual({ result: 'unchanged' });
    expect(await issueRecoveryCode(env.DB, id, base)).toEqual({ result: 'refused', reason: 'not_active' });
    expect(await auditLog()).toHaveLength(2);
  });

  it('makes one change and one entry when two arrive at the same moment', async () => {
    const { id, base } = await setup();
    const both = await Promise.all([suspendAccount(env.DB, id, base), suspendAccount(env.DB, id, base)]);
    expect(both.map((r) => r.result).sort()).toEqual(['changed', 'unchanged']);
    expect(await auditLog()).toHaveLength(1);
  });

  it('deleting takes the role with it, and an unknown account is refused', async () => {
    const { id } = await setup();
    await makeOrganiser('M0MEM');
    expect((await deleteAccount(env.DB, id, { now: NOV_15, actor: CLI })).result).toBe('changed');
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM organisers WHERE player_id = ?1').bind(id).first()).toEqual({ n: 0 });
    expect(await deleteAccount(env.DB, id, { now: NOV_15, actor: CLI })).toEqual({ result: 'refused', reason: 'deleted' });
    expect(await suspendAccount(env.DB, 999_999, { now: NOV_15, actor: CLI })).toEqual({ result: 'refused', reason: 'not_found' });
  });

  it('issues a code that the member can redeem, also for a loaded player without a key', async () => {
    const { base } = await setup();
    const id = await loadedPlayer('M0LDD');
    const issued = await issueRecoveryCode(env.DB, id, base);
    if (issued.result !== 'changed') throw new Error(issued.result);
    expect(issued.expiresAt).toBe(NOV_15 + 72 * 3600);
    expect(JSON.stringify(await auditLog())).not.toContain(issued.recoveryCode.slice(3, 12));
    expect((await new Client().post('/auth/register', { callsign: 'M0LDD' })).status).toBe(409); // no longer claimable
    expect((await new Client().post('/auth/recover', { callsign: 'M0LDD', recoveryCode: issued.recoveryCode })).status).toBe(200);
  });
});

describe('re-entering the key', () => {
  const context = (ip = '203.0.113.9') =>
    ({
      request: new Request('https://wm.test/', { headers: { 'CF-Connecting-IP': ip } }),
      env,
      now: NOV_15,
      log: () => undefined,
    }) as unknown as RequestContext;
  const counts = async () =>
    Object.fromEntries(
      (await env.DB.prepare("SELECT bucket, count FROM rate_limits WHERE bucket LIKE 'login-fail%'").all<{ bucket: string; count: number }>()).results.map(
        (r) => [r.bucket.split(':')[0], r.count],
      ),
    );

  it('accepts only the player’s own current key and counts wrong ones as failed sign-ins', async () => {
    const { accessKey } = await register('M0KEY');
    const { accessKey: other } = await register('M0OTH');
    const who = { playerId: await idOf('M0KEY'), callsign: 'M0KEY' };
    await requireOwnKey(context(), who, accessKey.toLowerCase());
    expect(await counts()).toEqual({ 'login-fail-ip': 0 }); // given back
    for (const wrong of [other, 'not a key'])
      await expect(requireOwnKey(context(), who, wrong)).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
    expect(await counts()).toEqual({ 'login-fail-ip': 2, 'login-fail-call': 2 });
  });

  it('stops after the sign-in limit', async () => {
    await register('M0KEY');
    const who = { playerId: await idOf('M0KEY'), callsign: 'M0KEY' };
    for (let i = 0; i < LIMITS.loginFailPerCallsign.max; i++)
      await expect(requireOwnKey(context(), who, 'wrong')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(requireOwnKey(context(), who, 'wrong')).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });
});

it('the unknown address helper accepts an unknown address and nothing else', async () => {
  for (const method of ['GET', 'HEAD', 'POST']) await expectUnknownAddress(await new Client().request(method, '/also-unknown'), method);
  await expect(expectUnknownAddress(await new Client().get('/me/export'))).rejects.toThrow();
});

// ---- Through the site's API ----

/** An organiser signed in on the site. */
async function organiser(callsign = 'M0ORG') {
  const { client, accessKey } = await register(callsign);
  return { client, accessKey, id: await makeOrganiser(callsign) };
}
const read = async <T>(client: Client, path: string): Promise<T> => {
  const res = await client.get(path);
  if (res.status !== 200) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
};
const refusalOf = async (res: Response) => {
  const { error } = (await res.json()) as { error: { code: string; details?: { reason?: string } } };
  return `${res.status} ${error.code}${error.details?.reason ? ` ${error.details.reason}` : ''}`;
};
const entry = (actor: string, action: string, subject: string | null, details: object = {}, at = NOV_15) =>
  env.DB.prepare('INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(at, actor, action, subject, JSON.stringify(details))
    .run();

describe('finding accounts (US2)', () => {
  const list = (client: Client, query = '') => read<OrganiserAccountList>(client, `/organiser/accounts${query}`);
  const names = async (client: Client, query: string) => (await list(client, query)).accounts.map((a) => a.callsign);

  it('pages by callsign, 25 at a time, deleted accounts last', async () => {
    const { client } = await organiser('M9ORG');
    for (let i = 0; i < 30; i++) await loadedPlayer(`M0A${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`);
    await deleteAccount(env.DB, await idOf('M0AAA'), { now: NOV_15, actor: CLI });
    const first = await list(client);
    expect([first.page, first.pageSize, first.total, first.accounts.length]).toEqual([1, 25, 31, 25]);
    expect(first.accounts[0]!.callsign).toBe('M0AAB');
    const second = await list(client, '?page=2');
    expect(second.accounts).toHaveLength(6);
    expect(second.accounts.at(-1)).toMatchObject({ callsign: null, status: 'deleted', noKey: false, deletionRequestedAt: null });
    expect((await list(client, '?page=3')).accounts).toEqual([]);
  });

  it('searches part of a callsign or an approved alias, and filters by status and label', async () => {
    const { client } = await organiser();
    await register('M0KEY');
    const loaded = await loadedPlayer('M0LDD');
    const aliased = await loadedPlayer('G4XYZ');
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO player_aliases (player_id, callsign, status, created_at) VALUES (?1, 'GB0SDR', 'approved', 0), (?1, 'GB9OLD', 'revoked', 0)",
      ).bind(aliased),
      env.DB.prepare("UPDATE players SET status = 'suspended', deletion_requested_at = ?2 WHERE id = ?1").bind(await idOf('M0KEY'), NOV_15),
    ]);
    await setHandicap('G4XYZ', 'thick');
    expect(await names(client, '?q=0k')).toEqual(['M0KEY']);
    expect(await names(client, '?q=gb0')).toEqual(['G4XYZ']);
    expect(await names(client, '?q=GB9')).toEqual([]);
    expect(await names(client, '?status=suspended')).toEqual(['M0KEY']);
    expect(await names(client, '?status=deleted')).toEqual([]);
    expect(await names(client, '?label=organiser')).toEqual(['M0ORG']);
    expect(await names(client, '?label=no-key')).toEqual(['G4XYZ', 'M0LDD']);
    expect(await names(client, '?label=deletion-requested')).toEqual(['M0KEY']);
    expect(await names(client, '?label=handicap')).toEqual(['G4XYZ']);
    expect(await names(client, '?q=M0&status=active&label=no-key')).toEqual(['M0LDD']);
    await deleteAccount(env.DB, loaded, { now: NOV_15, actor: CLI });
    expect(await names(client, '?q=DELETED')).toEqual([]); // the placeholder name is not a callsign
    for (const bad of ['?q=%25', '?q=M_', '?q=ABCDEFGHIJKLM', '?status=gone', '?label=x', '?page=0', '?page=x'])
      expect(await refusalOf(await client.get(`/organiser/accounts${bad}`)), bad).toBe('400 VALIDATION_FAILED');
  });

  it('shows what one account holds, and never a secret, a contact or a square', async () => {
    const me = await organiser();
    const { client, accessKey } = await register('M0MEM');
    const id = await idOf('M0MEM');
    await client.post('/imports', importBody([qso({ day: 2, grid: 'JO31', call: 'DL7SECRET' }), qso({ day: 3, grid: 'IO91' })]));
    await env.DB.prepare(
      "INSERT INTO player_aliases (player_id, callsign, status, created_at) VALUES (?1, 'GB0MEM', 'approved', 0), (?1, 'GB1OLD', 'revoked', 0)",
    )
      .bind(id)
      .run();
    const text = await (await me.client.get(`/organiser/accounts/${id}`)).text();
    const account = JSON.parse(text) as OrganiserAccount;
    expect(account).toMatchObject({
      id,
      callsign: 'M0MEM',
      status: 'active',
      isSelf: false,
      organiser: false,
      noKey: false,
      aliases: ['GB0MEM'],
      accessKeySince: '2026-11-15T12:00:00Z',
      recoveryCodeExpiresAt: null,
      lastSeenAt: '2026-11-15T12:00:00Z',
      signedInDevices: 1,
      stored: { contacts: 2, uploads: 1, finalStandings: 0, unfinishedResults: 1 },
      contactsCounted: 2,
      uploads: [{ at: '2026-11-15T12:00:00Z', received: 2, accepted: 2, duplicate: 0, rejected: 0 }],
      results: [],
      history: [],
      handicapRemovalReveals: false,
    });
    const secrets = (await env.DB.prepare('SELECT verifier AS s FROM credentials UNION ALL SELECT token_hash FROM sessions').all<{ s: string }>()).results.map(
      (r) => r.s,
    );
    for (const secret of [accessKey, ...secrets, 'DL7SECRET', 'JO31', 'IO91', 'GB1OLD']) expect(text).not.toContain(secret);
    for (const path of ['999999', '0', 'x']) expect((await me.client.get(`/organiser/accounts/${path}`)).status).toBe(404);
  });

  it('says what may be done, for each kind of account', async () => {
    const me = await organiser();
    const allowed = async (id: number) => {
      const a = await read<OrganiserAccount>(me.client, `/organiser/accounts/${id}`);
      return Object.entries(a.allowed)
        .filter(([, v]) => v)
        .map(([k]) => k)
        .sort();
    };
    await register('M0MEM');
    const member = await idOf('M0MEM');
    const loaded = await loadedPlayer('M0LDD');
    await register('M0TWO');
    const other = await idOf('M0TWO');
    expect(await allowed(member)).toEqual(['delete', 'handicap', 'makeOrganiser', 'recoveryCode', 'signOut', 'suspend']);
    expect(await allowed(loaded)).toEqual(['delete', 'handicap', 'recoveryCode', 'suspend']);
    expect(await allowed(me.id)).toEqual([]);
    await makeOrganiser('M0TWO');
    expect(await allowed(other)).toEqual(['handicap', 'removeOrganiser']);
    expect(await allowed(me.id)).toEqual(['removeOrganiser']);
    await suspendAccount(env.DB, member, { now: NOV_15, actor: CLI });
    expect(await allowed(member)).toEqual(['delete', 'handicap', 'restore']);
    await deleteAccount(env.DB, member, { now: NOV_15, actor: CLI });
    expect(await allowed(member)).toEqual([]);
    expect((await read<OrganiserAccount>(me.client, `/organiser/accounts/${member}`)).callsign).toBeNull();
  });

  it('shows results of finalised months only, and records nothing when read (FR-2021, FR-2025)', async () => {
    const me = await organiser();
    const id = await loadedPlayer('M0MEM');
    await me.client.get('/games/current');
    const [november, before] = ['2026-11', '2026-10'];
    await env.DB.prepare(
      `INSERT INTO games (id, starts_at, ends_at, submission_closes_at, rules_json, rules_hash, engine_version, fleet_seed, fleet_commitment, created_at, created_by, finalised_at)
       SELECT ?1, starts_at - 2678400, starts_at, starts_at, rules_json, 'h', '1', 's', 'c', 1, 'system', 2 FROM games WHERE id = ?2`,
    )
      .bind(before, november)
      .run();
    for (const [game, rank, score] of [
      [before, 2, 31],
      [november, null, 77],
    ])
      await env.DB.prepare('INSERT INTO game_results (game_id, player_id, eligible_qsos, score, final_rank, recalculated_at) VALUES (?1, ?2, 5, ?3, ?4, 1)')
        .bind(game, id, score, rank)
        .run();
    const audited = (await env.DB.prepare('SELECT COUNT(*) AS n FROM audit_log').first<{ n: number }>())!.n;
    const a = await read<OrganiserAccount>(me.client, `/organiser/accounts/${id}`);
    expect(a.results).toEqual([{ gameId: before, rank: 2, operators: 1, score: 31 }]);
    expect(a.stored).toMatchObject({ finalStandings: 1, unfinishedResults: 1 });
    expect([a.contactsCounted, a.lastSeenAt, a.noKey]).toEqual([10, null, true]);
    await read(me.client, '/organiser/accounts');
    await read(me.client, '/organiser/organisers');
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM audit_log').first<{ n: number }>())!.n).toBe(audited);
  });
});

describe('history of organiser actions (research R5)', () => {
  it('passes on only when, who, what, which account or month, and why', async () => {
    const me = await organiser();
    const id = await loadedPlayer('M0MEM', NOV_15 - 100);
    await entry('organiser', 'game.load', '2026-11', { source: 'secret.csv', operators: ['M0MEM'], note: 'from the club log' }, NOV_15 - 5);
    await entry('organiser', 'game.regenerate', '2026-11', { previousCommitment: 'aaaa', commitment: 'bbbb' }, NOV_15 - 4);
    await entry('organiser', 'settings.changed', 'club.name', { previous: 'X', value: 'Y' }, NOV_15 - 3);
    await entry('organiser', 'brand.new', 'M0MEM', { note: 'unknown', extra: 'hidden' }, NOV_15 - 2);
    await entry(`organiser:${me.id}`, 'player.suspended', 'M0MEM', { playerId: id, sessionsRevoked: 3, note: 'wrong claim' }, NOV_15 - 1);
    await entry(`player:${id}`, 'player.register', 'M0MEM');
    await entry('system', 'game.create', '2026-11');
    const at = (s: number) => new Date((NOV_15 - s) * 1000).toISOString().replace('.000', '');
    expect(await recentActions(env.DB, 20)).toEqual([
      { at: at(1), by: 'M0ORG', action: 'player.suspended', account: { id, callsign: 'M0MEM' }, gameId: null, reason: 'wrong claim' },
      { at: at(2), by: 'Command line', action: 'other', account: null, gameId: null, reason: null },
      { at: at(3), by: 'Command line', action: 'settings.changed', account: null, gameId: null, reason: null },
      { at: at(4), by: 'Command line', action: 'game.regenerate', account: null, gameId: '2026-11', reason: null },
      { at: at(5), by: 'Command line', action: 'game.load', account: null, gameId: '2026-11', reason: 'from the club log' },
    ]);
    expect(await recentActions(env.DB, 2)).toHaveLength(2);
  });

  it('matches an entry without an id only to an account that existed then', async () => {
    const id = await loadedPlayer('M0NEW', NOV_15);
    await entry('organiser', 'alias.added', 'M0NEW', { alias: 'GB0OLD', note: 'about the previous owner' }, NOV_15 - 1000);
    await entry('organiser', 'alias.added', 'M0NEW', { alias: 'GB0NEW', note: 'about this one' }, NOV_15 + 1000);
    await entry('organiser', 'sessions.revoked', 'M0NEW', { playerId: 424242, note: 'another account' }, NOV_15 + 2000);
    const history = await accountHistory(env.DB, { id, callsign: 'M0NEW', status: 'active' }, 50);
    expect(history.map((h) => h.reason)).toEqual(['about this one']);
    expect((await recentActions(env.DB, 20)).map((h) => [h.account?.callsign, h.reason])).toEqual([
      [undefined, null],
      ['M0NEW', 'about this one'],
      [undefined, null],
    ]);
  });

  it('a deleted account keeps its lines but loses callsign and reasons; a deleted organiser has no name', async () => {
    const me = await organiser();
    const { id: gone } = await organiser('M0GON');
    await register('M0MEM');
    const id = await idOf('M0MEM');
    await suspendAccount(env.DB, id, { now: NOV_15 + 1, actor: site(gone), reason: 'M0MEM was rude' });
    await entry('organiser', 'qso.removed', '2026-11', { callsign: 'M0MEM', note: 'M0MEM asked' }, NOV_15 + 2);
    await env.DB.prepare('DELETE FROM organisers WHERE player_id = ?1').bind(gone).run();
    await deleteAccount(env.DB, gone, { now: NOV_15 + 3, actor: CLI });
    await deleteAccount(env.DB, id, { now: NOV_15 + 4, actor: site(me.id), reason: 'asked to go' });
    const expected = [
      { by: 'M0ORG', action: 'player.deleted', account: { id, callsign: null }, reason: 'asked to go' },
      { by: 'Deleted player', action: 'player.suspended', account: { id, callsign: null }, reason: null },
    ];
    expect(await accountHistory(env.DB, { id, callsign: `DELETED-${id}`, status: 'deleted' }, 50)).toMatchObject(expected);
    const all = await recentActions(env.DB, 20);
    expect(all.filter((a) => a.account?.id === id)).toMatchObject(expected);
    expect(JSON.stringify(all)).not.toContain('M0MEM');
    expect(JSON.stringify(all)).not.toContain('M0GON');
  });
});

/** Everything an organiser can read now, as one text. */
async function everythingRead(client: Client, id: number): Promise<string> {
  const paths = ['/organiser/dashboard', '/organiser/accounts', `/organiser/accounts/${id}`, '/organiser/organisers'];
  return (await Promise.all(paths.map(async (p) => (await client.get(p)).text()))).join('\n');
}

describe('recovery codes (US3)', () => {
  const issue = (me: { client: Client; accessKey: string }, id: number, body: object = {}) =>
    me.client.post(`/organiser/accounts/${id}/recovery-code`, { reason: 'lost the key', currentAccessKey: me.accessKey, ...body });
  const redeem = (callsign: string, recoveryCode: string, now = NOV_15) => new Client(now).post('/auth/recover', { callsign, recoveryCode });

  it('gives a code once; it replaces earlier ones, signs the member out and lasts 72 hours', async () => {
    const me = await organiser();
    const { client, accessKey } = await register('M0MEM');
    const id = await idOf('M0MEM');
    const first = (await (await issue(me, id)).json()) as RecoveryCodeResponse;
    expect(first).toMatchObject({ expiresAt: '2026-11-18T12:00:00Z', account: { id, signedInDevices: 0, recoveryCodeExpiresAt: '2026-11-18T12:00:00Z' } });
    expect((await client.json(await client.get('/auth/me'))).authenticated).toBe(false);
    expect((await new Client().post('/auth/login', { callsign: 'M0MEM', accessKey })).status).toBe(200); // until the code is used
    const logged = vi.spyOn(console, 'log');
    const second = (await (await issue(me, id)).json()) as RecoveryCodeResponse;
    expect((await redeem('M0MEM', first.recoveryCode)).status).toBe(401);
    expect((await redeem('M0MEM', second.recoveryCode, NOV_15 + 72 * 3600 + 1)).status).toBe(401);
    expect((await redeem('M0MEM', second.recoveryCode)).status).toBe(200);
    expect((await new Client().post('/auth/login', { callsign: 'M0MEM', accessKey })).status).toBe(401);
    // It is nowhere else: not in the audit log, the server's log or anything an organiser can read.
    const { results } = await env.DB.prepare("SELECT verifier FROM credentials WHERE kind = 'recovery_code'").all<{ verifier: string }>();
    const everywhere = [JSON.stringify(await auditLog()), JSON.stringify(logged.mock.calls), await everythingRead(me.client, id)].join('\n');
    logged.mockRestore();
    for (const secret of [first.recoveryCode, second.recoveryCode, me.accessKey, ...results.map((r) => r.verifier)])
      for (const form of [secret, secret.replace(/^WM-|-/g, '')]) expect(everywhere).not.toContain(form);
    expect((await auditLog()).map((a) => [a.action, a.details.note])).toEqual(Array(2).fill(['recovery.issued', 'lost the key']));
  });

  it('works for a loaded member without a key, whose callsign can then no longer be claimed', async () => {
    const me = await organiser();
    const id = await loadedPlayer('M0LDD');
    const { recoveryCode, account } = (await (await issue(me, id)).json()) as RecoveryCodeResponse;
    expect(account.noKey).toBe(false);
    expect((await new Client().post('/auth/register', { callsign: 'M0LDD' })).status).toBe(409);
    expect((await redeem('M0LDD', recoveryCode)).status).toBe(200);
  });

  it('refuses without changing anything, and asks for the key last', async () => {
    const me = await organiser();
    const { client, accessKey: theirs } = await register('M0MEM');
    const id = await idOf('M0MEM');
    await register('M0TWO');
    const other = await makeOrganiser('M0TWO');
    const gone = await loadedPlayer('M0GON');
    await deleteAccount(env.DB, gone, { now: NOV_15, actor: CLI });
    const suspended = await loadedPlayer('M0SUS');
    await suspendAccount(env.DB, suspended, { now: NOV_15, actor: CLI });
    const before = (await auditLog()).length;
    const refusals = { [me.id]: 'self', [other]: 'target_organiser', [gone]: 'deleted', [suspended]: 'not_active' };
    for (const [target, reason] of Object.entries(refusals))
      expect(await refusalOf(await issue(me, Number(target), { currentAccessKey: 'wrong' }))).toBe(`409 ORGANISER_REFUSED ${reason}`);
    expect(await refusalOf(await issue(me, 999_999))).toBe('404 NOT_FOUND');
    expect(await refusalOf(await issue(me, id, { currentAccessKey: undefined }))).toBe('400 VALIDATION_FAILED');
    expect(await refusalOf(await issue(me, id, { currentAccessKey: theirs }))).toBe('401 INVALID_CREDENTIALS');
    expect(await auditLog()).toHaveLength(before);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM credentials WHERE kind = 'recovery_code'").first<{ n: number }>())!.n).toBe(0);
    expect((await client.json(await client.get('/auth/me'))).authenticated).toBe(true);
  });
});

describe('suspending, restoring and signing out (US4)', () => {
  const act = (client: Client, id: number, action: string, body: object = { reason: 'a reason' }) => client.post(`/organiser/accounts/${id}/${action}`, body);
  const status = async (client: Client, id: number, action: string) => {
    const res = await act(client, id, action);
    return res.status === 200 ? ((await res.json()) as { account: OrganiserAccount }).account : refusalOf(res);
  };
  const signedIn = async (client: Client) => (await client.json(await client.get('/auth/me'))).authenticated as boolean;
  const ranked = async () => {
    const body = (await (await new Client().get('/games/2026-11/leaderboard')).json()) as { entries: { callsign: string }[] };
    return body.entries.map((e) => e.callsign);
  };

  it('suspending signs the member out, stops sign-in and hides them from the live leaderboard; restoring undoes it', async () => {
    const me = await organiser();
    const { client, accessKey } = await register('M0MEM');
    const id = await idOf('M0MEM');
    await client.post('/imports', importBody([qso({ grid: 'JO31' })]));
    expect(await ranked()).toContain('M0MEM');
    expect(await status(me.client, id, 'suspend')).toMatchObject({ status: 'suspended', signedInDevices: 0, allowed: { restore: true, suspend: false } });
    expect(await signedIn(client)).toBe(false);
    expect((await new Client().post('/auth/login', { callsign: 'M0MEM', accessKey })).status).not.toBe(200);
    expect(await ranked()).not.toContain('M0MEM');
    expect(await status(me.client, id, 'restore')).toMatchObject({ status: 'active', signedInDevices: 0 });
    expect(await signedIn(client)).toBe(false); // the old session stays ended
    expect((await new Client().post('/auth/login', { callsign: 'M0MEM', accessKey })).status).toBe(200);
    expect(await ranked()).toContain('M0MEM');
  });

  it('signing out ends every session and leaves the key working', async () => {
    const me = await organiser();
    const { client, accessKey } = await register('M0MEM');
    const second = new Client();
    await second.post('/auth/login', { callsign: 'M0MEM', accessKey });
    expect(await status(me.client, await idOf('M0MEM'), 'sign-out')).toMatchObject({ signedInDevices: 0, status: 'active' });
    expect([await signedIn(client), await signedIn(second)]).toEqual([false, false]);
    expect((await second.post('/auth/login', { callsign: 'M0MEM', accessKey })).status).toBe(200);
  });

  it('says when there is nothing to do or it is not allowed, and then records nothing', async () => {
    const me = await organiser();
    await register('M0MEM');
    const id = await idOf('M0MEM');
    await register('M0TWO');
    const other = await makeOrganiser('M0TWO');
    const gone = await loadedPlayer('M0GON');
    await deleteAccount(env.DB, gone, { now: NOV_15, actor: CLI });
    const no = (reason: string) => `409 ORGANISER_REFUSED ${reason}`;
    for (const action of ['suspend', 'restore', 'sign-out']) {
      expect(await status(me.client, me.id, action)).toBe(no('self'));
      expect(await status(me.client, gone, action)).toBe(no('deleted'));
      expect(await status(me.client, 999_999, action)).toBe('404 NOT_FOUND');
      expect(await refusalOf(await act(me.client, id, action, {}))).toBe('400 VALIDATION_FAILED');
    }
    expect(await status(me.client, other, 'suspend')).toBe(no('target_organiser'));
    expect(await status(me.client, other, 'sign-out')).toBe(no('target_organiser'));
    expect(await status(me.client, id, 'restore')).toBe(no('not_suspended'));
    await act(me.client, id, 'sign-out');
    expect(await status(me.client, id, 'sign-out')).toBe(no('unchanged'));
    await act(me.client, id, 'suspend');
    expect(await status(me.client, id, 'suspend')).toBe(no('unchanged'));
    expect((await auditLog()).map((a) => a.action)).toEqual(['player.deleted', 'sessions.revoked', 'player.suspended']);
    // An organiser suspended from the command line can be let back in by another.
    await suspendAccount(env.DB, other, { now: NOV_15, actor: CLI });
    expect(await status(me.client, other, 'restore')).toMatchObject({ status: 'active', organiser: true });
  });

  it('two organisers at the same moment make one change and one entry', async () => {
    const [a, b] = [await organiser('M0AAA'), await organiser('M0BBB')];
    const id = await loadedPlayer('M0MEM');
    const both = await Promise.all([act(a.client, id, 'suspend'), act(b.client, id, 'suspend')]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await auditLog()).toHaveLength(1);
  });

  it('an organiser who loses the role while a change is under way gets the unknown address and changes nothing', async () => {
    const me = await organiser();
    const id = await loadedPlayer('M0MEM');
    // The role goes after the first check and before the batch.
    const o = { now: NOV_15, actor: site(me.id), reason: 'x', confirm: async () => void (await env.DB.prepare('DELETE FROM organisers').run()) };
    expect(await suspendAccount(env.DB, id, o)).toEqual({ result: 'refused', reason: 'actor' });
    expect((await player(id))!.status).toBe('active');
    expect(await auditLog()).toEqual([]);
    await expectUnknownAddress(await act(me.client, id, 'suspend'), 'POST');
  });
});

describe('dashboard (US5)', () => {
  const dashboard = (client: Client) => read<OrganiserDashboard>(client, '/organiser/dashboard');
  const names = (g: { accounts: { callsign: string }[] }) => g.accounts.map((a) => a.callsign);

  it('lists what is waiting, and drops it once it is dealt with', async () => {
    const me = await organiser();
    const empty = { count: 0, accounts: [] };
    expect((await dashboard(me.client)).attention).toEqual({ deletionRequests: empty, noKey: empty, claims: empty });

    const loaded = await loadedPlayer('M0LDD');
    await register('M0MEM');
    await register('M0TWO');
    const [member, other] = [await idOf('M0MEM'), await makeOrganiser('M0TWO')];
    await env.DB.prepare('UPDATE players SET deletion_requested_at = id WHERE id IN (?1, ?2)').bind(member, other).run();
    // A loaded callsign claimed by registering it (ADR-0032), and one claimed 15 days ago.
    await loadedPlayer('M0CLM');
    await register('M0CLM');
    await register('M0OLD');
    await entry(`player:${await idOf('M0OLD')}`, 'player.claimed', 'M0OLD', {}, NOV_15 - 15 * 86_400);
    const { attention } = await dashboard(me.client);
    expect(attention.deletionRequests).toEqual({
      count: 2,
      accounts: [
        { id: member, callsign: 'M0MEM', at: new Date(member * 1000).toISOString().replace('.000', ''), organiser: false },
        { id: other, callsign: 'M0TWO', at: new Date(other * 1000).toISOString().replace('.000', ''), organiser: true },
      ],
    });
    expect(attention.noKey).toEqual({ count: 1, accounts: [{ id: loaded, callsign: 'M0LDD', at: '2026-11-15T12:00:00Z' }] });
    expect(names(attention.claims)).toEqual(['M0CLM']);

    await suspendAccount(env.DB, await idOf('M0CLM'), { now: NOV_15, actor: CLI });
    await deleteAccount(env.DB, member, { now: NOV_15, actor: CLI });
    await issueRecoveryCode(env.DB, loaded, { now: NOV_15, actor: CLI });
    const after = (await dashboard(me.client)).attention;
    expect([names(after.deletionRequests), names(after.noKey), names(after.claims)]).toEqual([['M0TWO'], [], []]);
  });

  it('lists at most 50 accounts in a group but counts them all', async () => {
    const me = await organiser();
    await env.DB.batch(
      Array.from({ length: 53 }, (_, i) =>
        env.DB.prepare("INSERT INTO players (callsign, status, created_at, updated_at) VALUES (?1, 'active', 1, 1)").bind(`M${i % 10}L${10 + i}`),
      ),
    );
    const { noKey } = (await dashboard(me.client)).attention;
    expect([noKey.count, noKey.accounts.length]).toEqual([53, 50]);
  });

  it('shows of the month only what is public, with the number of contacts, and the newest 20 actions', async () => {
    const me = await organiser();
    const { client } = await register('M0MEM');
    await client.post('/imports', importBody([qso({ grid: 'JO31' }), qso({ grid: 'IO91' })]));
    const actor = `organiser:${me.id}`;
    for (let i = 0; i < 22; i++) await entry(i % 2 ? 'organiser' : actor, 'settings.changed', 'club.name', { note: `change ${i}` }, NOV_15 + i);
    const d = await dashboard(me.client);
    const open = await read<object>(new Client(), '/games/current');
    expect(d.currentGame).toEqual({ game: open, players: 1, contacts: 2 });
    expect(d.actions.map((a) => a.reason)).toEqual(Array.from({ length: 20 }, (_, i) => `change ${21 - i}`));
    expect(d.actions.slice(0, 2).map((a) => a.by)).toEqual(['Command line', 'M0ORG']);
  });
});

describe('deletion (US6)', () => {
  const remove = (me: { client: Client; accessKey: string }, id: number, body: object = {}) =>
    me.client.post(`/organiser/accounts/${id}/delete`, { reason: 'asked to go', confirm: 'M0MEM', currentAccessKey: me.accessKey, ...body });

  async function member() {
    const { client, accessKey } = await register('M0MEM');
    const id = await idOf('M0MEM');
    await env.DB.prepare(
      "INSERT INTO player_aliases (player_id, callsign, status, created_at) VALUES (?1, 'GB0MEM', 'approved', 0), (?1, 'G7OLD/P', 'revoked', 0)",
    )
      .bind(id)
      .run();
    await client.post('/imports', importBody([qso({ grid: 'JO31' })]));
    return { client, accessKey, id };
  }

  it('changes nothing without the callsign typed in, a reason that leaves the member out, and the right key', async () => {
    const me = await organiser();
    const { client, accessKey, id } = await member();
    const before = await player(id);
    for (const body of [{ confirm: undefined }, { confirm: 'M0ME' }, { confirm: 'GB0MEM' }, { reason: '' }, { currentAccessKey: undefined }])
      expect(await refusalOf(await remove(me, id, body)), JSON.stringify(body)).toBe('400 VALIDATION_FAILED');
    for (const reason of ['M0MEM asked', 'for m0 mem', 'M0-MEM', '(m0.mem)', 'was gb0mem', 'G7OLD P', 'g7old/p'])
      expect(await refusalOf(await remove(me, id, { reason, currentAccessKey: 'wrong' })), reason).toBe('400 VALIDATION_FAILED');
    expect(await refusalOf(await remove(me, id, { currentAccessKey: accessKey }))).toBe('401 INVALID_CREDENTIALS');
    expect(await player(id)).toEqual(before);
    expect(await auditLog()).toEqual([]);
    expect((await client.json(await client.get('/auth/me'))).authenticated).toBe(true);
  });

  it('refuses for yourself, an organiser, and an account already deleted', async () => {
    const me = await organiser();
    await register('M0TWO');
    const other = await makeOrganiser('M0TWO');
    const gone = await loadedPlayer('M0GON');
    await deleteAccount(env.DB, gone, { now: NOV_15, actor: CLI });
    expect(await refusalOf(await remove(me, me.id, { confirm: 'M0ORG' }))).toBe('409 ORGANISER_REFUSED self');
    expect(await refusalOf(await remove(me, other, { confirm: 'M0TWO' }))).toBe('409 ORGANISER_REFUSED target_organiser');
    expect(await refusalOf(await remove(me, gone, { confirm: 'M0GON' }))).toBe('409 ORGANISER_REFUSED deleted');
    expect(await refusalOf(await remove(me, 999_999))).toBe('404 NOT_FOUND');
  });

  it('removes the account, keeps final standings without a name, and leaves the callsign nowhere new', async () => {
    const me = await organiser();
    const { client, id } = await member();
    await env.DB.prepare(
      `INSERT INTO games (id, starts_at, ends_at, submission_closes_at, rules_json, rules_hash, engine_version, fleet_seed, fleet_commitment, created_at, created_by, finalised_at)
       SELECT '2026-10', starts_at - 2678400, starts_at, starts_at, rules_json, 'h', '1', 's', 'c', 1, 'system', 2 FROM games WHERE id = '2026-11'`,
    ).run();
    await env.DB.prepare(
      "INSERT INTO game_results (game_id, player_id, eligible_qsos, score, final_rank, display_callsign, recalculated_at) VALUES ('2026-10', ?1, 5, 9, 1, 'M0MEM', 1)",
    )
      .bind(id)
      .run();
    // An earlier action whose reason names the member.
    await me.client.post(`/organiser/accounts/${id}/sign-out`, { reason: 'M0MEM left a laptop' });
    const earlier = (await auditLog()).length;

    const res = await remove(me, id, { confirm: ' m0mem ' });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect((JSON.parse(text) as { account: OrganiserAccount }).account).toMatchObject({
      callsign: null,
      status: 'deleted',
      aliases: [],
      stored: { contacts: 0, uploads: 0, finalStandings: 1, unfinishedResults: 0 },
    });
    expect((await client.json(await client.get('/auth/me'))).authenticated).toBe(false);
    const board = await (await new Client().get('/games/2026-10/leaderboard')).text();
    expect(board).toContain('Deleted player');
    expect(JSON.stringify((await auditLog()).slice(earlier))).not.toMatch(/M0MEM|GB0MEM/);
    const everything = text + (await everythingRead(me.client, id)) + board;
    for (const name of ['M0MEM', 'GB0MEM', 'G7OLD', 'laptop']) expect(everything).not.toContain(name);
    expect(everything).toContain('asked to go');
    expect((await new Client().post('/auth/register', { callsign: 'M0MEM' })).status).toBe(201);
    // The new owner's page shows nothing of the old one.
    expect((await read<OrganiserAccount>(me.client, `/organiser/accounts/${await idOf('M0MEM')}`)).history).toEqual([]);
  });
});

describe('fog handicap (US7)', () => {
  const set = (client: Client, id: number, handicap: unknown) => client.post(`/organiser/accounts/${id}/handicap`, { reason: 'won twice', handicap });
  const account = async (res: Response) => ((await res.json()) as { account: OrganiserAccount }).account;

  it('sets, changes and removes one, and the member plays under it', async () => {
    const me = await organiser();
    const { client } = await register('M0MEM');
    const id = await idOf('M0MEM');
    const fogged = async () => (await client.json(await client.get('/auth/me'))).principal.fogHandicap as unknown;
    expect(await account(await set(me.client, id, 'thick'))).toMatchObject({ handicap: 'thick', handicapSetAt: '2026-11-15T12:00:00Z' });
    expect(await fogged()).toBe('thick');
    expect(await account(await set(me.client, id, 'fog'))).toMatchObject({ handicap: 'fog' });
    expect(await refusalOf(await set(me.client, id, 'fog'))).toBe('409 ORGANISER_REFUSED unchanged');
    expect(await account(await set(me.client, id, null))).toMatchObject({ handicap: null, handicapSetAt: null });
    expect(await fogged()).toBeNull();
    expect((await auditLog()).map((a) => [a.action, a.details.from, a.details.to])).toEqual([
      ['player.handicap_set', null, 'thick'],
      ['player.handicap_set', 'thick', 'fog'],
      ['player.handicap_removed', 'fog', undefined],
    ]);
  });

  it('refuses other values, yourself and deleted accounts, but not another organiser', async () => {
    const me = await organiser();
    await register('M0TWO');
    const other = await makeOrganiser('M0TWO');
    const gone = await loadedPlayer('M0GON');
    await deleteAccount(env.DB, gone, { now: NOV_15, actor: CLI });
    for (const bad of [undefined, 'none', '', 1, {}]) expect(await refusalOf(await set(me.client, other, bad))).toBe('400 VALIDATION_FAILED');
    expect(await refusalOf(await set(me.client, me.id, 'fog'))).toBe('409 ORGANISER_REFUSED self');
    expect(await refusalOf(await set(me.client, gone, 'fog'))).toBe('409 ORGANISER_REFUSED deleted');
    expect(await account(await set(me.client, other, 'thick'))).toMatchObject({ handicap: 'thick', organiser: true });
  });

  it('says when removal would show results: only thick fog, in a month that is not final, with results', async () => {
    const me = await organiser();
    const { client } = await register('M0MEM');
    const id = await idOf('M0MEM');
    const reveals = async () => (await read<OrganiserAccount>(me.client, `/organiser/accounts/${id}`)).handicapRemovalReveals;
    await set(me.client, id, 'thick');
    expect(await reveals()).toBe(false); // nothing to show yet
    await client.post('/imports', importBody([qso({ grid: 'JO31' })]));
    expect(await reveals()).toBe(true);
    await set(me.client, id, 'fog');
    expect(await reveals()).toBe(false);
    await set(me.client, id, 'thick');
    await env.DB.prepare("UPDATE games SET rules_json = json_set(rules_json, '$.fog', 'thick') WHERE id = '2026-11'").run();
    expect(await reveals()).toBe(false); // the whole month is in thick fog anyway
    await env.DB.prepare("UPDATE games SET rules_json = json_remove(rules_json, '$.fog'), finalised_at = 1").run();
    expect(await reveals()).toBe(false);
  });
});

describe('cost (SC-2008, research R9)', () => {
  /** Counts the queries one request makes and the rows they read. */
  function counting(db: D1Database) {
    const cost = { queries: 0, rows: 0 };
    const inner = new Map<object, D1PreparedStatement>();
    const note = <T extends { meta: object }>(r: T) => {
      cost.queries++;
      cost.rows += (r.meta as { rows_read?: number }).rows_read ?? 0;
      return r;
    };
    const wrap = (s: D1PreparedStatement): D1PreparedStatement => {
      const w = {
        bind: (...v: unknown[]) => wrap(s.bind(...v)),
        all: async () => note(await s.all()),
        run: async () => note(await s.run()),
        first: async (column?: string) => {
          const row = note(await s.all<Record<string, unknown>>()).results[0] ?? null;
          return column && row ? row[column] : row;
        },
      } as unknown as D1PreparedStatement;
      inner.set(w, s);
      return w;
    };
    const counted = {
      prepare: (text: string) => wrap(db.prepare(text)),
      batch: async (list: D1PreparedStatement[]) => (await db.batch(list.map((s) => inner.get(s)!))).map(note),
    } as unknown as D1Database;
    return { cost, counted };
  }

  it('every page stays within 20 queries and 7,000 rows for 250 accounts', async () => {
    const me = await organiser();
    await me.client.get('/games/current');
    const run = (text: string) => env.DB.prepare(text).run();
    const upTo = (n: number) => `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${n})`;
    await run(
      `${upTo(249)} INSERT INTO players (id, callsign, status, created_at, updated_at) SELECT 1000 + i, 'M' || (i % 10) || 'X' || (100 + i), 'active', 1, 1 FROM n`,
    );
    await run("INSERT INTO credentials (player_id, kind, verifier, created_at) SELECT id, 'access_key', 'v' || id, 1 FROM players WHERE id > 1060");
    await run(
      `${upTo(3)} INSERT INTO sessions (player_id, token_hash, created_at, expires_at, last_seen_at) SELECT p.id, p.id || '-' || i, 1, 9999999999, 1 FROM players p, n`,
    );
    // A year of finished months with everyone in them, and the running one.
    await run(
      `${upTo(12)} INSERT INTO games (id, starts_at, ends_at, submission_closes_at, rules_json, rules_hash, engine_version, fleet_seed, fleet_commitment, created_at, created_by, finalised_at)
         SELECT '2025-' || substr('0' || i, -2), i, i + 1, i + 2, g.rules_json, 'h', '1', 's', 'c', 1, 'system', 2 FROM n, games g WHERE g.id = '2026-11'`,
    );
    await run(
      'INSERT INTO game_results (game_id, player_id, eligible_qsos, score, final_rank, recalculated_at) SELECT g.id, p.id, 100, 5, 1, 1 FROM games g, players p',
    );
    // Every member has 20 uploads, each with its audit entry; the member looked at has 1,000 contacts.
    await run(
      `${upTo(20)} INSERT INTO imports (id, player_id, client_token, mode, batch_count, created_at, updated_at) SELECT p.id || '-' || i, p.id, i, 'merge', 1, i, i FROM players p, n`,
    );
    await run(
      `${upTo(20)} INSERT INTO audit_log (at, actor, action, subject, details_json) SELECT ${NOV_15} - i, 'player:' || p.id, 'import.completed', p.callsign, '{}' FROM players p, n`,
    );
    await run(
      `${upTo(60)} INSERT INTO audit_log (at, actor, action, subject, details_json) SELECT ${NOV_15} - i, 'organiser', 'player.suspended', 'M0X200', '{"playerId":1100,"note":"x"}' FROM n`,
    );
    await run(
      `${upTo(1000)} INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
         SELECT 1100, '2026-11', 'f' || i, 'M0X200', 'assumed', 'DL1ABC', i, '20m', 'FT8', 'JO31', 'x', 'x', 1 FROM n`,
    );
    const measured: Record<string, { queries: number; rows: number }> = {};
    for (const path of ['/dashboard', '/accounts', '/accounts?q=X2', '/accounts?label=no-key', '/accounts/1100', '/organisers']) {
      const { cost, counted } = counting(env.DB);
      const request = new Request(`${ORIGIN}/api/v1/organiser${path}`, { headers: { Cookie: me.client.cookie!, 'X-WM-Test-Now': String(NOV_15) } });
      const ctx = createExecutionContext();
      const res = await handleApi(request, { ...env, DB: counted }, ctx);
      await waitOnExecutionContext(ctx);
      expect(res.status, path).toBe(200);
      expect(cost.rows, path).toBeGreaterThan(0);
      measured[path] = cost;
    }
    console.info('organiser page cost', JSON.stringify(measured));
    for (const [path, cost] of Object.entries(measured)) {
      expect(cost.queries, path).toBeLessThanOrEqual(20);
      expect(cost.rows, path).toBeLessThanOrEqual(7_000);
    }
  }, 60_000);
});
