/** The account rules the command line and the organiser area share (spec 020, FR-2015, FR-2016, FR-2024). */
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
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
import { requireOwnKey } from '../src/auth/current-key.js';
import { LIMITS } from '../src/auth/guards.js';
import type { RequestContext } from '../src/http/router.js';
import { Client, NOV_15, expectUnknownAddress, loadedPlayer, makeOrganiser, register } from './helpers.js';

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
