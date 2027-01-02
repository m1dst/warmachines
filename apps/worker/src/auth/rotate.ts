/**
 * Changing the access key needs the current key as well as the session (spec 004 FR-417), so a stolen
 * session alone cannot take the account over. radio-kit's own handler asks only for the session, so
 * the key is checked here first and the change itself stays radio-kit's.
 */
import { readJson, requireObject, requireString } from '@sdarc/radio-kit/http';
import { ApiError } from '../http/errors.js';
import type { RequestContext } from '../http/router.js';
import { auth } from './auth.js';
import { isCurrentKey } from './current-key.js';
import { assertSameOrigin, consumeLimit, LIMITS } from './guards.js';

export async function rotateKey(c: RequestContext): Promise<Response> {
  assertSameOrigin(c);
  const { playerId } = await auth.requireSession(c);
  const body = requireObject(await readJson(c.request, 16 * 1024));
  const currentKey = requireString(body, 'currentAccessKey', 64);
  await consumeLimit(c, LIMITS.rotatePerPlayer, String(playerId));
  if (!(await isCurrentKey(c.env.DB, playerId, currentKey))) {
    c.log('warn', 'rotate_key_refused', {});
    throw new ApiError('INVALID_CREDENTIALS', 'That is not your current access key. If you have lost it, ask your organiser for a recovery code.');
  }
  return auth.rotateKey(c);
}
