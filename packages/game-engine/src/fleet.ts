/**
 * Deterministic fleet placement (ADR-0005). Machines are placed longest-first; for each
 * machine the legal placements are enumerated in canonical order, shuffled by the seeded
 * PRNG, and explored depth-first with backtracking, so a layout is found iff one exists
 * (within a generous search budget). Same seed + rules ⇒ same layout on every platform.
 */
import { canonicalJson, sha256Hex, type GameRules } from '@war-machines/shared';
import { Prng } from '@sdarc/radio-kit/random';
import { validateRules } from './rules.js';

export interface FleetMachine {
  ordinal: number;
  type: string;
  name: string;
  length: number;
  /** Cell indices (row·cols + col), ascending. Secret until reveal. */
  cells: number[];
}

export class FleetPlacementError extends Error {
  readonly code = 'FLEET_PLACEMENT_IMPOSSIBLE';
  constructor(message: string) {
    super(`FLEET_PLACEMENT_IMPOSSIBLE: ${message}`);
    this.name = 'FleetPlacementError';
  }
}

const SEARCH_BUDGET = 500_000;

function placementSeed(seed: string, rules: GameRules): string {
  return canonicalJson({
    seed,
    fleet: rules.fleet,
    placement: rules.placement,
    region: rules.region,
    maskId: rules.mask.id,
    maskCells: rules.mask.cells,
  });
}

/** All straight placements of `length` cells within the board, canonical order (H then V). */
function enumeratePlacements(length: number, cols: number, rows: number): number[][] {
  const out: number[][] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c + length <= cols; c++) out.push(Array.from({ length }, (_, k) => r * cols + c + k));
  if (length > 1) for (let c = 0; c < cols; c++) for (let r = 0; r + length <= rows; r++) out.push(Array.from({ length }, (_, k) => (r + k) * cols + c));
  return out;
}

function neighbours(index: number, cols: number, rows: number): number[] {
  const r = Math.floor(index / cols);
  const c = index % cols;
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const rr = r + dr;
      const cc = c + dc;
      if (rr >= 0 && cc >= 0 && rr < rows && cc < cols) out.push(rr * cols + cc);
    }
  return out;
}

export function generateFleet(seed: string, rules: GameRules): FleetMachine[] {
  if (typeof seed !== 'string' || seed.length === 0) throw new Error('Fleet seed must be a non-empty string');
  validateRules(rules);
  const total = rules.fleet.reduce((a, m) => a + m.length, 0);
  const eligible = [...rules.mask.cells].filter((c) => c === '1').length;
  if (total > eligible) throw new FleetPlacementError(`fleet needs ${total} cells but mask ${rules.mask.id} has only ${eligible} eligible cells`);
  const { cols, rows } = rules.region;
  const mask = rules.mask.cells;
  const noTouch = rules.placement.noTouch;
  const prng = new Prng(placementSeed(seed, rules));

  const order = rules.fleet.map((spec, ordinal) => ({ spec, ordinal })).sort((a, b) => b.spec.length - a.spec.length || a.ordinal - b.ordinal);
  const legalBase = new Map<number, number[][]>();
  for (const { spec } of order) {
    if (!legalBase.has(spec.length))
      legalBase.set(
        spec.length,
        enumeratePlacements(spec.length, cols, rows).filter((p) => p.every((i) => mask[i] === '1')),
      );
  }

  const owner = new Int16Array(cols * rows).fill(-1);
  const chosen: number[][] = new Array(rules.fleet.length);
  let nodes = 0;

  const fits = (cells: number[]): boolean => {
    for (const i of cells) {
      if (owner[i] !== -1) return false;
      if (noTouch) for (const n of neighbours(i, cols, rows)) if (owner[n] !== -1) return false;
    }
    return true;
  };

  const search = (k: number): boolean => {
    if (k === order.length) return true;
    if (++nodes > SEARCH_BUDGET) throw new FleetPlacementError('search budget exhausted; the mask/fleet combination is too constrained');
    const { spec, ordinal } = order[k]!;
    const candidates = legalBase.get(spec.length)!.filter(fits);
    prng.shuffle(candidates);
    for (const cells of candidates) {
      for (const i of cells) owner[i] = ordinal;
      chosen[ordinal] = cells;
      if (search(k + 1)) return true;
      for (const i of cells) owner[i] = -1;
    }
    return false;
  };

  if (!search(0)) {
    throw new FleetPlacementError(
      `no legal layout for fleet [${rules.fleet.map((m) => m.length).join(',')}] in mask ${rules.mask.id}` + (noTouch ? ' with the no-touch rule' : ''),
    );
  }

  return rules.fleet.map((spec, ordinal) => ({
    ordinal,
    type: spec.type,
    name: spec.name,
    length: spec.length,
    cells: [...chosen[ordinal]!].sort((a, b) => a - b),
  }));
}

/** Throws if a stored layout violates the rules (used on load and by replay verification). */
export function validateFleetLayout(fleet: FleetMachine[], rules: GameRules): void {
  const { cols, rows } = rules.region;
  if (fleet.length !== rules.fleet.length) throw new Error('Fleet size does not match rules');
  const owner = new Map<number, number>();
  fleet.forEach((m, i) => {
    const spec = rules.fleet[i]!;
    if (m.ordinal !== i || m.type !== spec.type || m.length !== spec.length || m.cells.length !== spec.length)
      throw new Error(`Machine ${i} does not match its specification`);
    const sorted = [...m.cells].sort((a, b) => a - b);
    const horizontal = sorted.every((c) => Math.floor(c / cols) === Math.floor(sorted[0]! / cols));
    const step = horizontal ? 1 : cols;
    sorted.forEach((c, k) => {
      if (!Number.isInteger(c) || c < 0 || c >= cols * rows) throw new Error(`Machine ${i} has an off-board cell`);
      if (k > 0 && c - sorted[k - 1]! !== step) throw new Error(`Machine ${i} is not straight and contiguous`);
      if (rules.mask.cells[c] !== '1') throw new Error(`Machine ${i} occupies a blocked cell`);
      if (owner.has(c)) throw new Error(`Machines ${owner.get(c)} and ${i} overlap`);
      owner.set(c, i);
    });
  });
  if (rules.placement.noTouch) {
    for (const [c, o] of owner)
      for (const n of neighbours(c, cols, rows)) {
        const other = owner.get(n);
        if (other !== undefined && other !== o) throw new Error(`Machines ${o} and ${other} touch`);
      }
  }
}

/** Public commitment published at game creation; verifiable after the reveal. */
export async function computeFleetCommitment(seed: string, fleet: FleetMachine[]): Promise<string> {
  return sha256Hex(canonicalJson({ seed, machines: fleet.map((m) => ({ ordinal: m.ordinal, type: m.type, length: m.length, cells: m.cells })) }));
}
