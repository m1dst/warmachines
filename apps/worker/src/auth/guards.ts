/** CSRF/origin guard, D1 fixed-window rate limiting, Turnstile verification, audit log. */
import { ApiError } from '../http/errors.js';
import type { RequestContext } from '../http/router.js';
import { hashIp } from './crypto.js';

/**
 * State-changing requests must be JSON (enforced by readJson) and carry an Origin equal to the
 * Worker's own origin. In development extra origins (e.g. the Vite dev server) may be allowed.
 */
export function assertSameOrigin(c: RequestContext): void {
  const origin = c.request.headers.get('Origin');
  const allowed = new Set([c.url.origin]);
  if (c.env.ENVIRONMENT === 'development' && c.env.DEV_ALLOWED_ORIGINS) {
    for (const o of c.env.DEV_ALLOWED_ORIGINS.split(',')) if (o.trim()) allowed.add(o.trim());
  }
  if (!origin || !allowed.has(origin)) {
    c.log('warn', 'csrf_rejected', { origin: origin ?? null });
    throw new ApiError('CSRF_REJECTED', 'Cross-site request rejected.');
  }
}

export function clientIp(c: RequestContext): string {
  return c.request.headers.get('CF-Connecting-IP') ?? 'unknown';
}

export async function ipKey(c: RequestContext): Promise<string> {
  const salt = c.env.IP_HASH_SALT ?? `unsalted:${c.env.INSTALLATION_ID ?? 'war-machines'}`;
  return hashIp(clientIp(c), salt);
}

export interface LimitSpec {
  name: string;
  limit: number;
  windowSeconds: number;
}

export const LIMITS = {
  registerPerIp: { name: 'register-ip', limit: 10, windowSeconds: 3600 },
  loginFailPerCallsign: { name: 'login-fail-call', limit: 10, windowSeconds: 900 },
  loginFailPerIp: { name: 'login-fail-ip', limit: 30, windowSeconds: 900 },
  recoverPerIp: { name: 'recover-ip', limit: 10, windowSeconds: 3600 },
  importPerPlayer: { name: 'import-player', limit: 300, windowSeconds: 3600 },
} satisfies Record<string, LimitSpec>;

function windowStart(now: number, spec: LimitSpec): number {
  return now - (now % spec.windowSeconds);
}

/** Throws RATE_LIMITED if the bucket is already at its limit (does not increment). */
export async function checkLimit(c: RequestContext, spec: LimitSpec, key: string): Promise<void> {
  const ws = windowStart(c.now, spec);
  const row = await c.env.DB.prepare('SELECT count FROM rate_limits WHERE bucket = ?1 AND window_start = ?2')
    .bind(`${spec.name}:${key}`, ws)
    .first<{ count: number }>();
  if (row && row.count >= spec.limit) {
    const retryAfter = ws + spec.windowSeconds - c.now;
    throw new ApiError(
      'RATE_LIMITED',
      'Too many attempts. Please wait and try again.',
      { retryAfterSeconds: retryAfter },
      { 'Retry-After': String(retryAfter) },
    );
  }
}

export function incrementStatement(c: RequestContext, spec: LimitSpec, key: string): D1PreparedStatement {
  const ws = windowStart(c.now, spec);
  return c.env.DB.prepare(
    `INSERT INTO rate_limits (bucket, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT (bucket) DO UPDATE SET count = CASE WHEN window_start = ?2 THEN count + 1 ELSE 1 END, window_start = ?2`,
  ).bind(`${spec.name}:${key}`, ws);
}

/** Check-and-increment in one round trip; throws when the limit is exceeded. */
export async function consumeLimit(c: RequestContext, spec: LimitSpec, key: string): Promise<void> {
  await checkLimit(c, spec, key);
  await incrementStatement(c, spec, key).run();
}

export async function verifyTurnstile(c: RequestContext, token: string | undefined): Promise<void> {
  const secret = c.env.TURNSTILE_SECRET_KEY;
  if (!secret) return;
  if (!token) throw new ApiError('TURNSTILE_FAILED', 'Please complete the human verification check.');
  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  form.append('remoteip', clientIp(c));
  let ok: boolean;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    ok = res.ok && ((await res.json()) as { success?: boolean }).success === true;
  } catch {
    ok = false;
  }
  if (!ok) throw new ApiError('TURNSTILE_FAILED', 'Human verification failed. Please try again.');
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
