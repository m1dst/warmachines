/** Checks a re-entered access key: for changing the key (FR-417) and for weighty organiser actions (spec 020, FR-2007). */
import { refundStatement } from '@sdarc/radio-kit/auth';
import { ApiError } from '../http/errors.js';
import type { RequestContext } from '../http/router.js';
import { auth } from './auth.js';
import { accessKeyVerifier } from './crypto.js';
import { consumeLimit, LIMITS } from './guards.js';

/** This player's live key only: an old key, a recovery code or another player's key is not it. */
export async function isCurrentKey(db: D1Database, playerId: number, input: string): Promise<boolean> {
  const verifier = await accessKeyVerifier(input);
  if (!verifier) return false;
  const live = await db
    .prepare("SELECT 1 AS ok FROM credentials WHERE player_id = ?1 AND kind = 'access_key' AND revoked_at IS NULL AND verifier = ?2")
    .bind(playerId, verifier)
    .first();
  return live !== null;
}

/**
 * Requires the signed-in person's own key. Counts as signing in does (radio-kit's `login`): every
 * attempt per client before the check, given back when right, and failures per callsign after it.
 */
export async function requireOwnKey(c: RequestContext, who: { playerId: number; callsign: string }, input: string): Promise<void> {
  const client = await auth.clientKey(c);
  await consumeLimit(c, LIMITS.loginFailPerIp, client);
  if (!(await isCurrentKey(c.env.DB, who.playerId, input))) {
    c.log('warn', 'own_key_refused', {});
    await consumeLimit(c, LIMITS.loginFailPerCallsign, who.callsign);
    throw new ApiError('INVALID_CREDENTIALS', 'That is not your current access key.');
  }
  await refundStatement(c.env.DB, LIMITS.loginFailPerIp, client, c.now).run();
}
