/**
 * Board geometry: region validation and Maidenhead square ↔ cell mapping.
 * One cell = one 4-character Maidenhead square (2° longitude × 1° latitude).
 * Columns are labelled A… west→east, rows 1… north→south. Cell index = row·cols + col.
 */
import { parseLocator, type EligibilityMask, type RegionDefinition } from '@war-machines/shared';

export class RegionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RegionError';
  }
}

export interface Cell {
  col: number;
  row: number;
}

export const CELL_WIDTH_DEG = 2;
export const CELL_HEIGHT_DEG = 1;
const COLUMN_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const CENTRAL_EUROPE_REGION: RegionDefinition = Object.freeze({
  id: 'central-europe-v1',
  name: 'Central Europe (2°E–22°E, 43°N–53°N)',
  west: 2,
  north: 53,
  cols: 10,
  rows: 10,
});

export function validateRegion(region: RegionDefinition): void {
  const { id, west, north, cols, rows } = region;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new RegionError('Region id must be a lowercase slug');
  if (!Number.isInteger(cols) || cols < 1 || cols > 26) throw new RegionError('Region cols must be an integer 1–26');
  if (!Number.isInteger(rows) || rows < 1 || rows > 26) throw new RegionError('Region rows must be an integer 1–26');
  if (!Number.isInteger(west) || (west + 180) % CELL_WIDTH_DEG !== 0)
    throw new RegionError('Region west must be an integer aligned to 2° Maidenhead square boundaries');
  if (!Number.isInteger(north)) throw new RegionError('Region north must be an integer (1° square boundary)');
  if (west < -180 || west + cols * CELL_WIDTH_DEG > 180) throw new RegionError('Region east edge exceeds 180°');
  if (north > 90 || north - rows * CELL_HEIGHT_DEG < -90) throw new RegionError('Region north/south edge exceeds ±90°');
}

export function validateMask(mask: EligibilityMask, region: RegionDefinition): void {
  if (mask.regionId !== region.id) throw new RegionError(`Mask ${mask.id} is for region ${mask.regionId}, not ${region.id}`);
  if (mask.cells.length !== region.cols * region.rows)
    throw new RegionError(`Mask ${mask.id} must have ${region.cols * region.rows} cells`);
  if (!/^[01]+$/.test(mask.cells)) throw new RegionError(`Mask ${mask.id} may only contain '0' and '1'`);
}

/** Maps a 4/6/8-character locator to a board cell, or null if malformed or off-board. */
export function locatorToCell(locator: string | null | undefined, region: RegionDefinition): Cell | null {
  const parsed = parseLocator(locator);
  if (!parsed) return null;
  const col = (parsed.lon - region.west) / CELL_WIDTH_DEG;
  const row = region.north - parsed.lat - CELL_HEIGHT_DEG;
  if (!Number.isInteger(col) || !Number.isInteger(row)) return null;
  if (col < 0 || col >= region.cols || row < 0 || row >= region.rows) return null;
  return { col, row };
}

export function cellIndex(cell: Cell, region: RegionDefinition): number {
  return cell.row * region.cols + cell.col;
}

export function cellFromIndex(index: number, region: RegionDefinition): Cell {
  return { col: index % region.cols, row: Math.floor(index / region.cols) };
}

export function cellLabel(cell: Cell | number, region: RegionDefinition): string {
  const c = typeof cell === 'number' ? cellFromIndex(cell, region) : cell;
  return `${COLUMN_LETTERS[c.col]}${c.row + 1}`;
}

export function columnLabel(col: number): string {
  return COLUMN_LETTERS[col] ?? '?';
}

export function cellBounds(index: number, region: RegionDefinition): { west: number; east: number; south: number; north: number } {
  const { col, row } = cellFromIndex(index, region);
  const west = region.west + col * CELL_WIDTH_DEG;
  const north = region.north - row * CELL_HEIGHT_DEG;
  return { west, east: west + CELL_WIDTH_DEG, south: north - CELL_HEIGHT_DEG, north };
}

/** The 4-character Maidenhead square covering a cell. */
export function cellSquare(index: number, region: RegionDefinition): string {
  const { west, south } = cellBounds(index, region);
  const x = west + 180;
  const y = south + 90;
  return (
    String.fromCharCode(65 + Math.floor(x / 20)) +
    String.fromCharCode(65 + Math.floor(y / 10)) +
    String(Math.floor((x % 20) / 2)) +
    String(Math.floor(y % 10))
  );
}

export function regionBounds(region: RegionDefinition): { west: number; east: number; south: number; north: number } {
  return {
    west: region.west,
    east: region.west + region.cols * CELL_WIDTH_DEG,
    north: region.north,
    south: region.north - region.rows * CELL_HEIGHT_DEG,
  };
}
