/** Rate limits for imports, and the audit log (spec 011-adopt-radio-kit: limits and origin checks are radio-kit's). */
import { consumeLimit as consumeWith, type LimitSpec } from '@sdarc/radio-kit/auth';
import type { RequestContext } from '../http/router.js';

export { assertSameOrigin } from '@sdarc/radio-kit/http';

export const LIMITS = {
  registerPerIp: { name: 'register-ip', max: 10, windowSeconds: 3600 },
  loginFailPerCallsign: { name: 'login-fail-call', max: 10, windowSeconds: 900 },
  loginFailPerIp: { name: 'login-fail-ip', max: 30, windowSeconds: 900 },
  recoverPerIp: { name: 'recover-ip', max: 10, windowSeconds: 3600 },
  /** Every attempt to change the key, right or wrong (FR-424). */
  rotatePerPlayer: { name: 'rotate-player', max: 5, windowSeconds: 3600 },
  importPerPlayer: { name: 'import-player', max: 300, windowSeconds: 3600 },
  /** Rebuild recomputes (and in shared-hits and team months rewrites) the whole month: kept rare. */
  rebuildPerPlayer: { name: 'rebuild-player', max: 10, windowSeconds: 3600 },
  /** Changes made in the organiser area, per organiser (spec 020, FR-2011). */
  organiserChange: { name: 'organiser-change', max: 60, windowSeconds: 3600 },
} satisfies Record<string, LimitSpec>;

/** Check-and-increment in one round trip; throws RATE_LIMITED when the limit is exceeded. */
export async function consumeLimit(c: RequestContext, spec: LimitSpec, key: string): Promise<void> {
  await consumeWith(c.env.DB, spec, key, c.now);
}

export function auditStatement(
  db: D1Database,
  now: number,
  actor: string,
  action: string,
  subject: string | null,
  details: Record<string, unknown> = {},
): D1PreparedStatement {
  return db
    .prepare('INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(now, actor, action, subject, JSON.stringify(details));
}
