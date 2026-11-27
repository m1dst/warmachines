import { describe, expect, it } from 'vitest';
import {
  CENTRAL_EUROPE_REGION,
  cellBounds,
  cellIndex,
  cellLabel,
  cellSquare,
  locatorToCell,
  validateMask,
  validateRegion,
  RegionError,
} from '../src/index.js';
import type { EligibilityMask, RegionDefinition } from '@war-machines/shared';

/** Independent reference implementation used to cross-check the engine (lon/lat → locator). */
function squareFor(lon: number, lat: number): string {
  const x = lon + 180;
  const y = lat + 90;
  return (
    String.fromCharCode(65 + Math.floor(x / 20)) +
    String.fromCharCode(65 + Math.floor(y / 10)) +
    String(Math.floor((x % 20) / 2)) +
    String(Math.floor(y % 10))
  );
}

const R = CENTRAL_EUROPE_REGION;

describe('default region', () => {
  it('spans 2°E–22°E and 43°N–53°N as 10×10', () => {
    expect(R).toMatchObject({ west: 2, north: 53, cols: 10, rows: 10 });
    expect(() => validateRegion(R)).not.toThrow();
  });

  it.each([
    ['JO20', 'B3'],
    ['JO31', 'C2'],
    ['JO40', 'D3'],
    ['JN58', 'E5'],
    ['JN69', 'F4'],
  ])('maps %s to %s (master spec examples)', (loc, label) => {
    const cell = locatorToCell(loc, R);
    expect(cell).not.toBeNull();
    expect(cellLabel(cell!, R)).toBe(label);
  });

  it('maps every one of the 100 cells exactly and round-trips', () => {
    const seen = new Set<number>();
    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 10; col++) {
        const lon = R.west + col * 2;
        const lat = R.north - row - 1;
        const sq = squareFor(lon, lat);
        const cell = locatorToCell(sq, R);
        expect(cell, sq).toEqual({ col, row });
        const idx = cellIndex(cell!, R);
        expect(idx).toBe(row * 10 + col);
        expect(cellSquare(idx, R)).toBe(sq);
        expect(cellLabel(cell!, R)).toBe(`${'ABCDEFGHIJ'[col]}${row + 1}`);
        expect(cellBounds(idx, R)).toEqual({ west: lon, east: lon + 2, south: lat, north: lat + 1 });
        seen.add(idx);
      }
    }
    expect(seen.size).toBe(100);
  });

  it('treats edges as half-open squares: west/south inclusive, east/north exclusive', () => {
    // West edge 2°E: JN13 (lon 2..4, lat 43..44) is A10; JN03 (lon 0..2) is off-board.
    expect(cellLabel(locatorToCell('JN13', R)!, R)).toBe('A10');
    expect(locatorToCell('JN03', R)).toBeNull();
    // East edge 22°E: KN03 (lon 20..22) is J10; KN13 (lon 22..24) is off-board.
    expect(cellLabel(locatorToCell('KN03', R)!, R)).toBe('J10');
    expect(locatorToCell('KN13', R)).toBeNull();
    // North edge 53°N: JO12 (lat 52..53) is A1; JO13 (lat 53..54) is off-board.
    expect(cellLabel(locatorToCell('JO12', R)!, R)).toBe('A1');
    expect(locatorToCell('JO13', R)).toBeNull();
    // South edge 43°N: JN13 on-board; JN12 (lat 42..43) off-board.
    expect(locatorToCell('JN12', R)).toBeNull();
    // Corners
    expect(cellLabel(locatorToCell('KO02', R)!, R)).toBe('J1');
    expect(locatorToCell('KO03', R)).toBeNull();
  });

  it('crosses Maidenhead field boundaries inside the board (J→K at 20°E, N→O at 50°N)', () => {
    expect(cellLabel(locatorToCell('JO90', R)!, R)).toBe('I3'); // lon 18, lat 50
    expect(cellLabel(locatorToCell('KO00', R)!, R)).toBe('J3'); // lon 20, lat 50
    expect(cellLabel(locatorToCell('JN99', R)!, R)).toBe('I4'); // lat 49
  });

  it('uses only the first four characters of 6- and 8-character locators', () => {
    expect(locatorToCell('JO20ab', R)).toEqual(locatorToCell('JO20', R));
    expect(locatorToCell('JO20AB12', R)).toEqual(locatorToCell('JO20', R));
    expect(locatorToCell('JN58TD', R)).toEqual({ col: 4, row: 4 });
  });

  it('rejects malformed locators and off-board squares', () => {
    for (const bad of ['', 'JO2', 'JO20A', 'XX00', 'IO91', 'KP20', 'FN20', null, undefined]) {
      expect(locatorToCell(bad as string, R)).toBeNull();
    }
  });
});

describe('non-default regions', () => {
  it('handles negative longitudes and latitudes', () => {
    const south: RegionDefinition = { id: 'test-sw', name: 'SW', west: -10, north: 0, cols: 10, rows: 10 };
    validateRegion(south);
    expect(locatorToCell(squareFor(-10, -1), south)).toEqual({ col: 0, row: 0 });
    expect(locatorToCell(squareFor(8, -10), south)).toEqual({ col: 9, row: 9 });
    expect(locatorToCell(squareFor(10, -5), south)).toBeNull();
    expect(locatorToCell(squareFor(-12, -5), south)).toBeNull();
  });

  it('supports non-square boards with labels beyond J', () => {
    const wide: RegionDefinition = { id: 'wide', name: 'Wide', west: -20, north: 60, cols: 12, rows: 8 };
    validateRegion(wide);
    expect(cellLabel({ col: 11, row: 7 }, wide)).toBe('L8');
  });

  it.each([
    [{ west: 3 }, 'west'],
    [{ west: 2.5 }, 'west'],
    [{ north: 53.5 }, 'north'],
    [{ cols: 0 }, 'cols'],
    [{ rows: 27 }, 'rows'],
    [{ west: 170, cols: 10 }, 'east edge'],
    [{ north: -85, rows: 10 }, 'south edge'],
    [{ north: 91 }, 'north'],
    [{ id: '' }, 'id'],
  ])('rejects invalid region %o', (patch, why) => {
    expect(() => validateRegion({ ...R, ...patch } as RegionDefinition), why).toThrow(RegionError);
  });
});

describe('eligibility mask validation', () => {
  const ok: EligibilityMask = {
    id: 'm',
    regionId: R.id,
    version: 1,
    cells: '1'.repeat(100),
    method: 'test',
    generatedAt: '2026-11-27T00:00:00Z',
  };
  it('accepts a well-formed mask', () => expect(() => validateMask(ok, R)).not.toThrow());
  it('rejects wrong length, characters and region', () => {
    expect(() => validateMask({ ...ok, cells: '1'.repeat(99) }, R)).toThrow(RegionError);
    expect(() => validateMask({ ...ok, cells: '2'.repeat(100) }, R)).toThrow(RegionError);
    expect(() => validateMask({ ...ok, regionId: 'other' }, R)).toThrow(RegionError);
  });
});
