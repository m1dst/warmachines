import { describe, expect, it } from 'vitest';
import type { EligibilityMask, GameRules } from '@war-machines/shared';
import {
  DEFAULT_RULES,
  FleetPlacementError,
  Prng,
  computeFleetCommitment,
  generateFleet,
  validateFleetLayout,
} from '../src/index.js';

function withMask(cells: string, extra: Partial<GameRules> = {}): GameRules {
  const mask: EligibilityMask = { ...DEFAULT_RULES.mask, id: 'test-mask', cells };
  return { ...DEFAULT_RULES, ...extra, mask };
}

describe('PRNG', () => {
  it('is deterministic per seed and differs across seeds', () => {
    const a = new Prng('seed-a');
    const b = new Prng('seed-a');
    const c = new Prng('seed-b');
    const sa = Array.from({ length: 8 }, () => a.nextUint32());
    expect(Array.from({ length: 8 }, () => b.nextUint32())).toEqual(sa);
    expect(Array.from({ length: 8 }, () => c.nextUint32())).not.toEqual(sa);
  });
  it('produces unbiased integers within range', () => {
    const p = new Prng('dist');
    const counts = new Array(7).fill(0);
    for (let i = 0; i < 70_000; i++) counts[p.nextInt(7)]++;
    for (const n of counts) expect(Math.abs(n - 10_000)).toBeLessThan(500);
    expect(() => p.nextInt(0)).toThrow();
  });
  it('pins the reference sequence (cross-platform determinism guard)', () => {
    const p = new Prng('war-machines');
    expect(Array.from({ length: 4 }, () => p.nextUint32())).toMatchSnapshot();
  });
});

describe('fleet generation', () => {
  it('is deterministic for the same seed and rules', () => {
    const a = generateFleet('abc123', DEFAULT_RULES);
    const b = generateFleet('abc123', DEFAULT_RULES);
    expect(a).toEqual(b);
    expect(generateFleet('abc124', DEFAULT_RULES)).not.toEqual(a);
  });

  it('pins a golden layout for the default rules', () => {
    expect(generateFleet('golden-seed-0001', DEFAULT_RULES)).toMatchSnapshot();
  });

  it('always yields straight, contiguous, in-mask, non-overlapping machines (2,000 seeds)', () => {
    const { cols } = DEFAULT_RULES.region;
    for (let i = 0; i < 2000; i++) {
      const fleet = generateFleet(`seed-${i}`, DEFAULT_RULES);
      expect(fleet).toHaveLength(DEFAULT_RULES.fleet.length);
      const used = new Set<number>();
      for (const m of fleet) {
        expect(m.cells).toHaveLength(m.length);
        const rows = m.cells.map((c) => Math.floor(c / cols));
        const colsOf = m.cells.map((c) => c % cols);
        const horizontal = rows.every((r) => r === rows[0]);
        const vertical = colsOf.every((c) => c === colsOf[0]);
        expect(horizontal || vertical).toBe(true);
        const sorted = [...m.cells].sort((x, y) => x - y);
        const step = horizontal ? 1 : cols;
        sorted.forEach((c, k) => k > 0 && expect(c - sorted[k - 1]!).toBe(step));
        for (const c of m.cells) {
          expect(DEFAULT_RULES.mask.cells[c]).toBe('1');
          expect(used.has(c)).toBe(false);
          used.add(c);
        }
      }
      expect(() => validateFleetLayout(fleet, DEFAULT_RULES)).not.toThrow();
    }
  });

  it('keeps machine order and specs from the rules', () => {
    const fleet = generateFleet('x', DEFAULT_RULES);
    expect(fleet.map((m) => [m.ordinal, m.type, m.length])).toEqual(
      DEFAULT_RULES.fleet.map((s, i) => [i, s.type, s.length]),
    );
  });

  it('respects the optional no-touch rule', () => {
    const rules = { ...DEFAULT_RULES, placement: { noTouch: true } };
    const cols = rules.region.cols;
    for (let i = 0; i < 300; i++) {
      const fleet = generateFleet(`nt-${i}`, rules);
      const owner = new Map<number, number>();
      fleet.forEach((m) => m.cells.forEach((c) => owner.set(c, m.ordinal)));
      for (const [c, o] of owner) {
        const r = Math.floor(c / cols);
        const k = c % cols;
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) {
            const rr = r + dr;
            const kk = k + dc;
            if (rr < 0 || kk < 0 || rr >= rules.region.rows || kk >= cols) continue;
            const other = owner.get(rr * cols + kk);
            if (other !== undefined) expect(other).toBe(o);
          }
      }
    }
  });

  it('finds the only legal layouts in a tight mask via backtracking', () => {
    // Eligible cells: row0 c0-3 (4), row2 c0-2 (3), row4 c0-2 (3), row6 c0-1 (2), row8 c0-1 (2).
    const cells = Array.from({ length: 100 }, (_, i) => {
      const r = Math.floor(i / 10);
      const c = i % 10;
      const ok = (r === 0 && c < 4) || ((r === 2 || r === 4) && c < 3) || ((r === 6 || r === 8) && c < 2);
      return ok ? '1' : '0';
    }).join('');
    const rules = withMask(cells);
    for (let i = 0; i < 50; i++) {
      const fleet = generateFleet(`tight-${i}`, rules);
      expect(fleet.find((m) => m.length === 4)!.cells.sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    }
  });

  it('fails clearly when no legal placement exists', () => {
    const cells = '1'.repeat(10) + '0'.repeat(90); // a single row of 10 cannot hold 14 cells
    expect(() => generateFleet('any', withMask(cells))).toThrow(FleetPlacementError);
    expect(() => generateFleet('any', withMask('0'.repeat(100)))).toThrow(/FLEET_PLACEMENT_IMPOSSIBLE/);
  });

  it('validateFleetLayout rejects tampered layouts', () => {
    const fleet = generateFleet('v', DEFAULT_RULES);
    const broken = fleet.map((m) => ({ ...m, cells: [...m.cells] }));
    broken[1]!.cells[0] = broken[0]!.cells[0]!;
    expect(() => validateFleetLayout(broken, DEFAULT_RULES)).toThrow();
  });
});

describe('fleet commitment', () => {
  it('is a deterministic SHA-256 over seed and canonical layout', async () => {
    const fleet = generateFleet('commit', DEFAULT_RULES);
    const a = await computeFleetCommitment('commit', fleet);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await computeFleetCommitment('commit', fleet)).toBe(a);
    expect(await computeFleetCommitment('commit2', fleet)).not.toBe(a);
  });
});
