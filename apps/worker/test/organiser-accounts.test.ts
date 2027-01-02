/** The account rules the command line and the organiser area share (spec 020, FR-2015, FR-2016, FR-2024). */
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { OrganiserAccount, OrganiserAccountList } from '@war-machines/shared';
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
import { requireOwnKey } from '../src/auth/current-key.js';
import { LIMITS } from '../src/auth/guards.js';
import type { RequestContext } from '../src/http/router.js';
import { Client, NOV_15, expectUnknownAddress, importBody, loadedPlayer, makeOrganiser, qso, register, setHandicap } from './helpers.js';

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
