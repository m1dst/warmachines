/** Sign-in routes (ADR-0004; spec 011-adopt-radio-kit): radio-kit's handlers under War Machines' identity and policy. */
import type { FogHandicap } from '@war-machines/shared';
import { isoUtc } from '@war-machines/shared';
import { auth } from '../auth/auth.js';
import { register } from '../auth/claim.js';
import { rotateKey } from '../auth/rotate.js';
import type { RequestContext, Router } from '../http/router.js';

export function registerAuthRoutes(router: Router): void {
  router.post('/auth/register', register);
  router.post('/auth/login', auth.login);
  router.post('/auth/recover', auth.recover);
  router.post('/auth/rotate-key', rotateKey);
  router.post('/auth/logout', auth.logout);
  router.get('/auth/me', me);
}

/**
 * radio-kit's `/auth/me`, plus the signed-in player's fog handicap (spec 018), so pages drawn from
 * public data (the welcome page's battlefield) can fog the board for them. One read, only when
 * someone is signed in; a signed-out response is radio-kit's unchanged. Active organisers also get
 * `organiser: true` (spec 020); for everyone else the field is absent.
 */
async function me(c: RequestContext): Promise<Response> {
  const res = await auth.me(c);
  if (!res.ok) return res;
  const body = (await res.clone().json()) as { principal?: { playerId: number } | null };
  if (!body.principal) return res;
  const row = await c.env.DB.prepare(
    `SELECT fog_handicap, fog_handicap_set_at,
            status = 'active' AND EXISTS (SELECT 1 FROM organisers o WHERE o.player_id = players.id) AS organiser
       FROM players WHERE id = ?1`,
  )
    .bind(body.principal.playerId)
    .first<{ fog_handicap: FogHandicap | null; fog_handicap_set_at: number | null; organiser: number }>();
  const handicap = row?.fog_handicap ?? null;
  // When it was set, so the web can show its banner again after a change (dismissed per browser).
  const since = handicap && row?.fog_handicap_set_at != null ? isoUtc(row.fog_handicap_set_at) : null;
  const out = { ...body, principal: { ...body.principal, fogHandicap: handicap, fogHandicapSince: since, ...(row?.organiser ? { organiser: true } : {}) } };
  const headers = new Headers(res.headers);
  headers.delete('Content-Length'); // the body grew
  return new Response(JSON.stringify(out), { status: res.status, headers });
}
