/**
 * The organiser area's API (spec 020; contracts/api.md). Only the guard, input checks and answers
 * live here; the rules are in `accounts/`. These handlers never read the fleet, a seed, shots or a
 * member's contacts, and read results of finalised months only (research R8).
 */
import { normalizeCallsign, type OrganiserList, type OrganiserRefusal } from '@war-machines/shared';
import type { ChangeOptions, Refused } from '../accounts/actions.js';
import { grantOrganiser, isActiveOrganiser, listOrganisers, removeOrganiser } from '../accounts/organisers.js';
import { auth } from '../auth/auth.js';
import { requireOwnKey } from '../auth/current-key.js';
import { LIMITS, assertSameOrigin, consumeLimit } from '../auth/guards.js';
import { readJson, requireObject, requireString } from '../http/body.js';
import { ApiError } from '../http/errors.js';
import { json } from '../http/response.js';
import { unknownAddress, type Handler, type RequestContext, type Router } from '../http/router.js';

const REASON_MAX = 300;

interface Organiser {
  playerId: number;
  callsign: string;
}

/**
 * Lets only a signed-in, active organiser past. Everyone else gets exactly what an address that does
 * not exist gives (FR-2005), so call it before anything that can answer differently: the origin
 * check, the body, the limits. `requireSession` would answer 401 and clear the cookie.
 */
async function requireOrganiser(c: RequestContext): Promise<Organiser> {
  const p = await auth.getPrincipal(c);
  if (!p || p.status !== 'active' || !(await isActiveOrganiser(c.env.DB, p.playerId))) throw unknownAddress();
  return { playerId: p.playerId, callsign: p.callsign };
}

/** The checks every change shares, in the contract's order. */
async function organiserChange(c: RequestContext): Promise<{ me: Organiser; body: Record<string, unknown>; change: ChangeOptions }> {
  const me = await requireOrganiser(c);
  assertSameOrigin(c);
  const body = requireObject(await readJson(c.request, 16 * 1024));
  await consumeLimit(c, LIMITS.organiserChange, String(me.playerId));
  return { me, body, change: { now: c.now, actor: { kind: 'site', playerId: me.playerId }, reason: reasonFrom(body) } };
}

function reasonFrom(body: Record<string, unknown>): string {
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  // eslint-disable-next-line no-control-regex
  if (!reason || reason.length > REASON_MAX || /[\u0000-\u001f\u007f]/.test(reason))
    throw new ApiError('VALIDATION_FAILED', `Give a reason of 1 to ${REASON_MAX} characters, on one line.`, { field: 'reason' });
  return reason;
}

/** Asks for the organiser's own key as the last check before the change (FR-2007). */
function withOwnKey(c: RequestContext, me: Organiser, body: Record<string, unknown>, change: ChangeOptions): ChangeOptions {
  const key = requireString(body, 'currentAccessKey', 64);
  return { ...change, confirm: () => requireOwnKey(c, me, key) };
}

const REFUSED: Record<OrganiserRefusal, string> = {
  self: 'You cannot do this to your own account. Another organiser or the command line can.',
  target_organiser: 'This account is an organiser. Remove the organiser role first.',
  unchanged: 'The account is already like that. Nothing was changed.',
  not_active: 'This account is suspended. Restore it first.',
  not_suspended: 'This account is not suspended.',
  deleted: 'This account has been deleted.',
  not_registered: 'No account has this callsign.',
  no_key: 'This member has no access key yet, so they cannot be an organiser.',
  already_organiser: 'This member is already an organiser.',
  not_organiser: 'This member is not an organiser.',
  last_organiser: 'You are the only active organiser. Add another first, or use the command line.',
};

function refusal({ reason }: Refused): ApiError {
  // The role went between the first check and the change: from now on this address does not exist.
  if (reason === 'actor') return unknownAddress();
  if (reason === 'not_found') return new ApiError('NOT_FOUND', 'No such account');
  return new ApiError('ORGANISER_REFUSED', REFUSED[reason], { reason });
}

function accountId(c: RequestContext): number {
  const id = /^[1-9]\d{0,14}$/.test(c.params.id ?? '') ? Number(c.params.id) : 0;
  if (!id) throw new ApiError('NOT_FOUND', 'No such account');
  return id;
}

async function organiserList(db: D1Database, me: Organiser): Promise<OrganiserList> {
  const organisers = (await listOrganisers(db)).map((o) => ({ ...o, isSelf: o.id === me.playerId }));
  return { organisers, canStepDown: organisers.some((o) => !o.isSelf && o.status === 'active') };
}

async function organisers(c: RequestContext): Promise<Response> {
  const me = await requireOrganiser(c);
  return json(await organiserList(c.env.DB, me));
}

async function addOrganiser(c: RequestContext): Promise<Response> {
  const { me, body, change } = await organiserChange(c);
  const callsign = normalizeCallsign(requireString(body, 'callsign', 20));
  const options = withOwnKey(c, me, body, change);
  const member = await c.env.DB.prepare("SELECT id FROM players WHERE callsign = ?1 AND status <> 'deleted'").bind(callsign).first<{ id: number }>();
  if (!member) throw refusal({ result: 'refused', reason: 'not_registered' });
  const done = await grantOrganiser(c.env.DB, member.id, options);
  if (done.result === 'refused') throw refusal(done);
  return json(await organiserList(c.env.DB, me));
}

async function dropOrganiser(c: RequestContext): Promise<Response> {
  const { me, change } = await organiserChange(c);
  const id = accountId(c);
  const done = await removeOrganiser(c.env.DB, id, change);
  if (done.result === 'refused') throw refusal(done);
  // After giving up their own role they may no longer see the list.
  return json(id === me.playerId ? { organisers: null } : await organiserList(c.env.DB, me));
}

export function registerOrganiserRoutes(router: Router): void {
  const get = (path: string, handler: Handler) => router.get(`/organiser${path}`, handler);
  const post = (path: string, handler: Handler) => router.post(`/organiser${path}`, handler);
  get('/organisers', organisers);
  post('/organisers', addOrganiser);
  post('/organisers/:id/remove', dropOrganiser);
}
