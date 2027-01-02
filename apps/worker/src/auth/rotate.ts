/**
 * Changing the access key needs the current key as well as the session (spec 004 FR-417), so a stolen
 * session alone cannot take the account over. radio-kit's own handler asks only for the session, so
 * the key is checked here first and the change itself stays radio-kit's.
 */
import { readJson, requireObject, requireString } from '@sdarc/radio-kit/http';
import { ApiError } from '../http/errors.js';
import type { RequestContext } from '../http/router.js';
import { auth } from './auth.js';
import { accessKeyVerifier } from './crypto.js';
import { assertSameOrigin, consumeLimit, LIMITS } from './guards.js';

export async function rotateKey(c: RequestContext): Promise<Response> {
  assertSameOrigin(c);
  const { playerId } = await auth.requireSession(c);
  const body = requireObject(await readJson(c.request, 16 * 1024));
  const currentKey = requireString(body, 'currentAccessKey', 64);
  await consumeLimit(c, LIMITS.rotatePerPlayer, String(playerId));
  const verifier = await accessKeyVerifier(currentKey);
  // This player's live key only: an old key, a recovery code or another player's key is refused.
  const live = verifier
    ? await c.env.DB.prepare("SELECT 1 AS ok FROM credentials WHERE player_id = ?1 AND kind = 'access_key' AND revoked_at IS NULL AND verifier = ?2")
        .bind(playerId, verifier)
        .first()
    : null;
  if (!live) {
    c.log('warn', 'rotate_key_refused', {});
    throw new ApiError('INVALID_CREDENTIALS', 'That is not your current access key. If you have lost it, ask your organiser for a recovery code.');
  }
  return auth.rotateKey(c);
}
