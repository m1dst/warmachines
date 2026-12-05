/**
 * Access keys and recovery codes: 26 Crockford base32 characters (130 bits), displayed as
 * `WM-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX` (spec 011-adopt-radio-kit: radio-kit's format with War
 * Machines' prefix). Generation needs a CSPRNG and lives in the Worker and scripts.
 */
import { formatAccessKey as formatWith, normalizeAccessKey as normalizeWith } from '@sdarc/radio-kit/auth/keys';

export { CROCKFORD_ALPHABET, encodeCrockford, KEY_CHARS } from '@sdarc/radio-kit/auth/keys';

export const KEY_PREFIX = 'WM';
const WAR_MACHINES = { keyPrefix: KEY_PREFIX };

export function formatAccessKey(raw: string): string {
  return formatWith(WAR_MACHINES, raw);
}

/** Normalises user input to the 26-character raw key, or null if malformed. */
export function normalizeAccessKey(input: string): string | null {
  return normalizeWith(WAR_MACHINES, input);
}
