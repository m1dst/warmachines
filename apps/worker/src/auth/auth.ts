/**
 * Access-key sign-in, sessions and recovery (ADR-0004; spec 011-adopt-radio-kit): radio-kit's,
 * under War Machines' frozen identity and with War Machines' policy: its rate limits, base-callsign
 * rule, registration modes, Turnstile on registration only, and its audit rows.
 */
import { createAuth } from '@sdarc/radio-kit/auth';
import { isValidBaseCallsign, normalizeCallsign } from '@war-machines/shared';
import type { Env } from '../env.js';
import { ApiError } from '../http/errors.js';
import type { RequestContext } from '../http/router.js';
import { IDENTITY } from '../identity.js';
import { loadSettings } from '../services/settings.js';
import { auditStatement, LIMITS } from './guards.js';

const AUDIT_ACTION = { register: 'player.register', recover: 'credential.recovered', 'rotate-key': 'credential.rotated' } as const;

/** Refuses registration per the club's mode; also applied when a loaded player is claimed (claim.ts). */
export async function mayRegister(c: RequestContext, callsign: string): Promise<void> {
  const settings = await loadSettings(c.env.DB);
  if (settings.registrationMode === 'closed') throw new ApiError('REGISTRATION_CLOSED', 'Registration is closed. Please contact your club organiser.');
  if (settings.registrationMode === 'allowlist') {
    const ok = await c.env.DB.prepare('SELECT 1 AS ok FROM registration_allowlist WHERE callsign = ?1').bind(callsign).first();
    if (!ok) throw new ApiError('NOT_ALLOWLISTED', 'This callsign is not on the club list. Please contact your club organiser.');
  }
}

export const auth = createAuth<Env>(IDENTITY, {
  limits: {
    register: LIMITS.registerPerIp,
    loginFailPerCallsign: LIMITS.loginFailPerCallsign,
    loginFailPerClient: LIMITS.loginFailPerIp,
    recover: LIMITS.recoverPerIp,
  },
  validateCallsign(input) {
    const callsign = normalizeCallsign(input);
    return isValidBaseCallsign(callsign)
      ? { ok: true, callsign }
      : { ok: false, message: 'Enter your base callsign without prefixes or suffixes (for example G4ABC, not G4ABC/P).' };
  },
  mayRegister,
  turnstileOn: ['register'],
  audit(db, fact) {
    // War Machines records registration, recovery and key rotation; signing out is not audited.
    if (fact.action === 'logout-all') return null;
    return auditStatement(db, fact.at, fact.playerId === null ? 'system' : `player:${fact.playerId}`, AUDIT_ACTION[fact.action], fact.callsign);
  },
});
