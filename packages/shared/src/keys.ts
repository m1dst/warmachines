/**
 * Access keys and recovery codes: 26 Crockford base32 characters (130 bits),
 * displayed as `WM-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX`. Generation needs a CSPRNG and
 * lives in the Worker / scripts; formatting and normalisation are shared.
 */
export const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const KEY_CHARS = 26;
export const KEY_PREFIX = 'WM';

export function formatAccessKey(raw: string): string {
  const groups = raw.match(/.{1,4}/g) ?? [];
  return [KEY_PREFIX, ...groups].join('-');
}

/** Normalises user input to the 26-character raw key, or null if malformed. */
export function normalizeAccessKey(input: string): string | null {
  let s = input.trim().toUpperCase().replace(/[\s-]/g, '');
  if (s.startsWith(KEY_PREFIX) && s.length === KEY_CHARS + KEY_PREFIX.length) s = s.slice(KEY_PREFIX.length);
  s = s.replace(/[IL]/g, '1').replace(/O/g, '0');
  if (s.length !== KEY_CHARS) return null;
  for (const ch of s) if (!CROCKFORD_ALPHABET.includes(ch)) return null;
  return s;
}

/** Encodes random bytes to Crockford base32 (5 bits per char), producing `chars` characters. */
export function encodeCrockford(bytes: Uint8Array, chars = KEY_CHARS): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5 && out.length < chars) {
      out += CROCKFORD_ALPHABET[(buffer >> (bits - 5)) & 31];
      bits -= 5;
    }
    buffer &= (1 << bits) - 1;
  }
  if (out.length < chars) throw new Error('Not enough random bytes for key');
  return out;
}
