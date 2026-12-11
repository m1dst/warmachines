/** PNG resolution marker (spec 016, research R7). */
import { describe, expect, it } from 'vitest';
import { crc32, setPngDpi } from './export.js';

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];

function chunk(type: string, data: number[]): number[] {
  const t = [...type].map((c) => c.charCodeAt(0));
  const len = data.length;
  const crc = crc32(new Uint8Array([...t, ...data]));
  return [
    (len >>> 24) & 255,
    (len >>> 16) & 255,
    (len >>> 8) & 255,
    len & 255,
    ...t,
    ...data,
    (crc >>> 24) & 255,
    (crc >>> 16) & 255,
    (crc >>> 8) & 255,
    crc & 255,
  ];
}

function chunks(png: Uint8Array): { type: string; data: Uint8Array; crcOk: boolean }[] {
  const out = [];
  let at = 8;
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  while (at < png.length) {
    const len = v.getUint32(at);
    const type = String.fromCharCode(...png.slice(at + 4, at + 8));
    const data = png.slice(at + 8, at + 8 + len);
    const crc = v.getUint32(at + 8 + len);
    out.push({ type, data, crcOk: crc === crc32(png.slice(at + 4, at + 8 + len)) });
    at += 12 + len;
  }
  return out;
}

const IHDR = chunk('IHDR', [0, 0, 13, 180, 0, 0, 9, 176, 8, 2, 0, 0, 0]); // 3508 x 2480, RGB
const IDAT = chunk('IDAT', [1, 2, 3, 4, 5]);
const IEND = chunk('IEND', []);

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});

describe('setPngDpi', () => {
  it('adds a pHYs chunk right after IHDR saying 300 dots per inch', () => {
    const png = new Uint8Array([...SIG, ...IHDR, ...IDAT, ...IEND]);
    const out = setPngDpi(png, 300);
    const cs = chunks(out);
    expect(cs.map((c) => c.type)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND']);
    expect(cs.every((c) => c.crcOk)).toBe(true);
    const v = new DataView(cs[1]!.data.buffer, cs[1]!.data.byteOffset);
    expect([v.getUint32(0), v.getUint32(4), cs[1]!.data[8]]).toEqual([11811, 11811, 1]);
    // Everything else is unchanged.
    expect(Array.from(out.slice(0, 8 + IHDR.length))).toEqual([...SIG, ...IHDR]);
    expect(Array.from(out.slice(8 + IHDR.length + 21))).toEqual([...IDAT, ...IEND]);
  });

  it('replaces an existing pHYs chunk', () => {
    const old = chunk('pHYs', [0, 0, 11, 19, 0, 0, 11, 19, 1]); // 72 dpi
    const out = setPngDpi(new Uint8Array([...SIG, ...IHDR, ...old, ...IDAT, ...IEND]), 300);
    const cs = chunks(out);
    expect(cs.map((c) => c.type)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND']);
    expect(new DataView(cs[1]!.data.buffer, cs[1]!.data.byteOffset).getUint32(0)).toBe(11811);
  });

  it('leaves data that is not a PNG unchanged', () => {
    const junk = new Uint8Array([1, 2, 3]);
    expect(setPngDpi(junk, 300)).toBe(junk);
  });
});
