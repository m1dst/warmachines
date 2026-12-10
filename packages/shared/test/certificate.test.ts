/** Certificate display helpers (spec 016). */
import { describe, expect, it } from 'vitest';
import { certificateFileName, certificateNumber, certificatePath, crockford32, medalFor, ordinal, placing } from '../src/index.js';

describe('medals and placing', () => {
  it('gives gold, silver and bronze to ranks 1 to 3 only', () => {
    expect([1, 2, 3, 4, 10].map(medalFor)).toEqual(['gold', 'silver', 'bronze', null, null]);
  });

  it('writes English ordinals, including the teens', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111, 112].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '101st',
      '111th',
      '112th',
    ]);
  });

  it('says the place out of the operators, joint for ties, and singular for one operator', () => {
    expect(placing(3, 24, false)).toBe('3rd of 24 operators');
    expect(placing(2, 24, true)).toBe('Joint 2nd of 24 operators');
    expect(placing(1, 1, false)).toBe('1st of 1 operator');
  });
});

describe('certificate number', () => {
  it('uses the Crockford base32 alphabet, most significant bits first', () => {
    expect(crockford32(new Uint8Array([0, 0, 0, 0, 0]), 8)).toBe('00000000');
    expect(crockford32(new Uint8Array([255, 255, 255, 255, 255]), 8)).toBe('ZZZZZZZZ');
    // 0x08 = 00001 000.. : first five bits 00001 -> '1'
    expect(crockford32(new Uint8Array([0x08, 0, 0, 0, 0]), 2)).toBe('10');
    expect(crockford32(new Uint8Array([0x12, 0x34, 0x56, 0x78, 0x9a]), 8)).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(crockford32(new Uint8Array([0x12, 0x34, 0x56, 0x78, 0x9a]), 8)).toBe('28T5CY4T');
  });

  it('starts with WM and the compact battle id', () => {
    expect(certificateNumber('2026-12b', 'K7Q4XM2D')).toBe('WM-2612B-K7Q4XM2D');
    expect(certificateNumber('2026-01', 'K7Q4XM2D')).toBe('WM-2601-K7Q4XM2D');
  });
});

describe('certificate file names and paths', () => {
  it('names files from the callsign and battle, with characters not allowed in file names replaced', () => {
    expect(certificateFileName('G4ABC', '2026-12', 'pdf')).toBe('G4ABC-war-machines-2026-12.pdf');
    expect(certificateFileName('DL/G4ABC/P', '2026-12b', 'png')).toBe('DL-G4ABC-P-war-machines-2026-12b.png');
    expect(certificateFileName('a b:c*?', '2026-12', 'pdf')).toBe('a-b-c---war-machines-2026-12.pdf');
  });

  it('encodes the callsign in the page path', () => {
    expect(certificatePath('2026-12b', 'DL/G4ABC/P')).toBe('/certificates/2026-12b/DL%2FG4ABC%2FP');
    expect(certificatePath('2026-12', 'G4ABC')).toBe('/certificates/2026-12/G4ABC');
  });
});
