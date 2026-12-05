/** Sessions (ADR-0004; spec 011-adopt-radio-kit): radio-kit's, through War Machines' auth instance. */
import type { SessionPrincipal } from '@sdarc/radio-kit/auth';
import type { RequestContext } from '../http/router.js';
import { auth } from './auth.js';

export { SESSION_TTL_SECONDS } from '@sdarc/radio-kit/auth';
export type { SessionPrincipal };

/** Resolves the principal for the request, or null. Expired/revoked sessions return null. */
export function getPrincipal(c: RequestContext): Promise<SessionPrincipal | null> {
  return auth.getPrincipal(c);
}

/** Requires an authenticated session; distinguishes "never signed in" from "expired". */
export function requirePrincipal(c: RequestContext, opts: { allowSuspended?: boolean } = {}): Promise<SessionPrincipal> {
  return auth.requireSession(c, opts);
}
