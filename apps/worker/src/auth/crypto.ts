/**
 * Credential primitives (ADR-0004). Keys/codes: 130 bits from crypto.getRandomValues, Crockford
 * base32. Verifiers: SHA-256 with domain separation — safe for uniformly random high-entropy
 * secrets and cheap enough for the 10 ms CPU budget.
 */
import { encodeCrockford, formatAccessKey, normalizeAccessKey, sha256Hex, toHex } from '@war-machines/shared';

const KEY_DOMAIN = 'war-machines/access-key/v1\u0000';
const RECOVERY_DOMAIN = 'war-machines/recovery-code/v1\u0000';
const SESSION_DOMAIN = 'war-machines/session/v1\u0000';

export function generateSecretRaw(): string {
  const bytes = new Uint8Array(17); // 136 bits; 26 chars × 5 bits = 130 bits used
  crypto.getRandomValues(bytes);
  return encodeCrockford(bytes);
}

export function generateAccessKey(): { display: string; raw: string } {
  const raw = generateSecretRaw();
  return { raw, display: formatAccessKey(raw) };
}

export async function accessKeyVerifier(input: string): Promise<string | null> {
  const raw = normalizeAccessKey(input);
  if (!raw) return null;
  return `sha256:${await sha256Hex(KEY_DOMAIN + raw)}`;
}

export async function recoveryCodeVerifier(input: string): Promise<string | null> {
  const raw = normalizeAccessKey(input);
  if (!raw) return null;
  return `sha256:${await sha256Hex(RECOVERY_DOMAIN + raw)}`;
}

export function generateSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export async function sessionTokenHash(token: string): Promise<string> {
  return sha256Hex(SESSION_DOMAIN + token);
}

export async function hashIp(ip: string, salt: string): Promise<string> {
  return (await sha256Hex(`ip\u0000${salt}\u0000${ip}`)).slice(0, 32);
}

export function randomId(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return toHex(b);
}
