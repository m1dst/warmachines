/**
 * Certificate display rules shared by the Worker and the web app (spec 016): podium medals, the
 * placing line, certificate numbers, file names and page paths. Pure, no I/O.
 */
import type { Medal } from './api.js';

/** Gold, silver or bronze for final ranks 1 to 3 (tied players share the rank, so the medal). */
export function medalFor(rank: number): Medal | null {
  return rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : null;
}

/** English ordinal: 1st, 2nd, 3rd, 4th, 11th, 21st. */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'th' : (({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th');
  return `${n}${suffix}`;
}

/** "3rd of 24 operators", "Joint 2nd of 24 operators", "1st of 1 operator". */
export function placing(rank: number, operators: number, tied: boolean): string {
  return `${tied ? 'Joint ' : ''}${ordinal(rank)} of ${operators} operator${operators === 1 ? '' : 's'}`;
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** The first `chars` Crockford base32 characters of `bytes`, most significant bits first, no padding. */
export function crockford32(bytes: Uint8Array, chars: number): string {
  let out = '';
  for (let i = 0; i < chars; i++) {
    let v = 0;
    for (let b = 0; b < 5; b++) {
      const bit = i * 5 + b;
      const byte = bytes[bit >> 3] ?? 0;
      v = (v << 1) | ((byte >> (7 - (bit & 7))) & 1);
    }
    out += CROCKFORD[v];
  }
  return out;
}

/** "WM-2612B-K7Q4XM2D": the battle id without its dash (and century), then the code. */
export function certificateNumber(gameId: string, code: string): string {
  return `WM-${gameId.slice(2).replace('-', '').toUpperCase()}-${code}`;
}

/** "G4ABC-war-machines-2026-12.pdf"; characters other than letters, digits and dashes become dashes. */
export function certificateFileName(callsign: string, gameId: string, ext: 'pdf' | 'png'): string {
  return `${callsign.replace(/[^A-Za-z0-9-]/g, '-')}-war-machines-${gameId}.${ext}`;
}

/** Site path of a certificate page; portable callsigns ("DL/G4ABC/P") are encoded. */
export function certificatePath(gameId: string, callsign: string): string {
  return `/certificates/${gameId}/${encodeURIComponent(callsign)}`;
}
