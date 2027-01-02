/**
 * The organiser area's API (spec 020; contracts/api.md). Only the guard, input checks and answers
 * live here; the rules are in `accounts/`. These handlers never read the fleet, a seed, shots or a
 * member's contacts, and read results of finalised months only (research R8).
 */
import {
  normalizeCallsign,
  type AccountStatus,
  type OrganiserAccount,
  type OrganiserAccountList,
  type OrganiserDashboard,
  type OrganiserList,
  type OrganiserChangeResponse,
  type OrganiserRefusal,
  type RecoveryCodeResponse,
  isoUtc,
} from '@war-machines/shared';
import {
  deleteAccount,
  issueRecoveryCode,
  restoreAccount,
  setFogHandicap,
  signOutEverywhere,
  suspendAccount,
  type ChangeOptions,
  type Outcome,
  type Refused,
} from '../accounts/actions.js';
import { grantOrganiser, isActiveOrganiser, listOrganisers, removeOrganiser } from '../accounts/organisers.js';
import { recentActions } from '../accounts/history.js';
import { ACCOUNT_LABELS, PAGE_SIZE, attention, getAccount, listAccounts, monthContacts, type AccountLabel } from '../accounts/queries.js';
import { auth } from '../auth/auth.js';
import { requireOwnKey } from '../auth/current-key.js';
import { LIMITS, assertSameOrigin, consumeLimit } from '../auth/guards.js';
import { readJson, requireObject, requireString } from '../http/body.js';
import { ApiError } from '../http/errors.js';
import { json } from '../http/response.js';
import { unknownAddress, type Handler, type RequestContext, type Router } from '../http/router.js';
import { loadRulesChanges, toDetail } from '../services/games.js';
import { currentGame } from './games.js';

const REASON_MAX = 300;
const DASHBOARD_ACTIONS = 20;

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
  if (reason === 'names_member')
    return new ApiError('VALIDATION_FAILED', 'Leave their callsign and aliases out of the reason: it is kept after the account has gone.', { field: 'reason' });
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

/** The month is exactly what everyone may see of it (`toDetail`), plus how many contacts counted. */
async function dashboard(c: RequestContext): Promise<Response> {
  await requireOrganiser(c);
  const db = c.env.DB;
  const g = await currentGame(c);
  const [waiting, rulesChanges, contacts, actions] = await Promise.all([
    attention(db, c.now),
    loadRulesChanges(db, g),
    monthContacts(db, g.id),
    recentActions(db, DASHBOARD_ACTIONS),
  ]);
  const game = toDetail(g, c.now, rulesChanges);
  const body: OrganiserDashboard = { attention: waiting, currentGame: { game, players: game.playerCount, contacts }, actions };
  return json(body);
}

const STATUSES: readonly AccountStatus[] = ['active', 'suspended', 'deleted'];

/** One of a fixed list from the query string, or undefined when absent or empty. */
function choice<T extends string>(c: RequestContext, name: string, allowed: readonly T[]): T | undefined {
  const v = c.url.searchParams.get(name) || undefined;
  if (v !== undefined && !allowed.includes(v as T)) throw new ApiError('VALIDATION_FAILED', `${name} must be one of: ${allowed.join(', ')}`, { field: name });
  return v as T | undefined;
}

async function accounts(c: RequestContext): Promise<Response> {
  await requireOrganiser(c);
  const q = (c.url.searchParams.get('q') ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9/]{0,12}$/.test(q)) throw new ApiError('VALIDATION_FAILED', 'Search for up to 12 letters, digits and /.', { field: 'q' });
  const pageText = c.url.searchParams.get('page') || '1';
  if (!/^[1-9]\d{0,4}$/.test(pageText)) throw new ApiError('VALIDATION_FAILED', 'page must be a whole number from 1', { field: 'page' });
  const page = Number(pageText);
  const filter = { q, status: choice(c, 'status', STATUSES), label: choice<AccountLabel>(c, 'label', ACCOUNT_LABELS), page };
  const body: OrganiserAccountList = { page, pageSize: PAGE_SIZE, ...(await listAccounts(c.env.DB, filter)) };
  return json(body);
}

async function readAccount(c: RequestContext, me: Organiser, id: number): Promise<OrganiserAccount> {
  const found = await getAccount(c.env.DB, id, me.playerId, c.now);
  if (!found) throw new ApiError('NOT_FOUND', 'No such account');
  return found;
}

async function account(c: RequestContext): Promise<Response> {
  const me = await requireOrganiser(c);
  return json(await readAccount(c, me, accountId(c)));
}

/** The result of a change that was made; anything else becomes its refusal. */
function made<T extends object>(done: Outcome<T>): { result: 'changed' } & T {
  if (done.result === 'changed') return done;
  throw refusal(done.result === 'unchanged' ? { result: 'refused', reason: 'unchanged' } : done);
}

/** A change that needs nothing but a reason, answered with the account as it is afterwards. */
function simpleChange(act: (db: D1Database, id: number, o: ChangeOptions) => Promise<Outcome>): Handler {
  return async (c) => {
    const { me, change } = await organiserChange(c);
    const id = accountId(c);
    made(await act(c.env.DB, id, change));
    const answer: OrganiserChangeResponse = { account: await readAccount(c, me, id) };
    return json(answer);
  };
}

async function recoveryCode(c: RequestContext): Promise<Response> {
  const { me, body, change } = await organiserChange(c);
  const id = accountId(c);
  const done = made(await issueRecoveryCode(c.env.DB, id, withOwnKey(c, me, body, change)));
  // The only time the code exists outside this organiser's screen. Never log it (FR-2018).
  const answer: RecoveryCodeResponse = { account: await readAccount(c, me, id), recoveryCode: done.recoveryCode, expiresAt: isoUtc(done.expiresAt) };
  return json(answer);
}

async function handicap(c: RequestContext): Promise<Response> {
  const { me, body, change } = await organiserChange(c);
  const id = accountId(c);
  const to = body.handicap;
  if (to !== 'fog' && to !== 'thick' && to !== null) throw new ApiError('VALIDATION_FAILED', 'handicap must be fog, thick or null', { field: 'handicap' });
  made(await setFogHandicap(c.env.DB, id, to, change));
  const answer: OrganiserChangeResponse = { account: await readAccount(c, me, id) };
  return json(answer);
}

async function removeAccount(c: RequestContext): Promise<Response> {
  const { me, body, change } = await organiserChange(c);
  const id = accountId(c);
  const confirm = normalizeCallsign(requireString(body, 'confirm', 20));
  const options = withOwnKey(c, me, body, change);
  const member = await c.env.DB.prepare("SELECT callsign FROM players WHERE id = ?1 AND status <> 'deleted'").bind(id).first<{ callsign: string }>();
  if (member && member.callsign !== confirm) throw new ApiError('VALIDATION_FAILED', `Type ${member.callsign} to confirm the deletion.`, { field: 'confirm' });
  made(await deleteAccount(c.env.DB, id, options));
  const answer: OrganiserChangeResponse = { account: await readAccount(c, me, id) };
  return json(answer);
}

export function registerOrganiserRoutes(router: Router): void {
  const get = (path: string, handler: Handler) => router.get(`/organiser${path}`, handler);
  const post = (path: string, handler: Handler) => router.post(`/organiser${path}`, handler);
  get('/dashboard', dashboard);
  get('/accounts', accounts);
  get('/accounts/:id', account);
  post('/accounts/:id/suspend', simpleChange(suspendAccount));
  post('/accounts/:id/restore', simpleChange(restoreAccount));
  post('/accounts/:id/sign-out', simpleChange(signOutEverywhere));
  post('/accounts/:id/handicap', handicap);
  post('/accounts/:id/recovery-code', recoveryCode);
  post('/accounts/:id/delete', removeAccount);
  get('/organisers', organisers);
  post('/organisers', addOrganiser);
  post('/organisers/:id/remove', dropOrganiser);
}
