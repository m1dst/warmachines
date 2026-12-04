/**
 * Credential primitives (ADR-0004; spec 011-adopt-radio-kit: radio-kit's, under War Machines'
 * frozen identity, so every existing key, recovery code and session still verifies).
 */
import { credentialCrypto } from '@sdarc/radio-kit/auth';
import { randomHex } from '@war-machines/shared';
import { IDENTITY } from '../identity.js';

const cc = credentialCrypto(IDENTITY);

export const generateSecretRaw = (): string => cc.generateSecretRaw();
export const generateAccessKey = (): { display: string; raw: string } => cc.generateAccessKey();
export const accessKeyVerifier = (input: string): Promise<string | null> => cc.accessKeyVerifier(input);
export const recoveryCodeVerifier = (input: string): Promise<string | null> => cc.recoveryCodeVerifier(input);
export const generateSessionToken = (): string => cc.generateSessionToken();
export const sessionTokenHash = (token: string): Promise<string> => cc.sessionTokenHash(token);
export const hashIp = (ip: string, salt: string): Promise<string> => cc.hashClientAddress(ip, salt);

export function randomId(): string {
  return randomHex(16);
}
