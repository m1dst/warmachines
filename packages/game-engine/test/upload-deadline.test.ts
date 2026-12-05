/** Upload deadlines: ADR-0022. */
import { describe, expect, it } from 'vitest';
import { monthWindow, type GameRules } from '@war-machines/shared';
import { DEFAULT_RULES, computePlayerResult, validateRules, type EngineQso } from '../src/index.js';

const WINDOW = monthWindow('2026-11')!;
const HOUR = 3600;
const rules: GameRules = { ...DEFAULT_RULES, uploadWithinHours: 24, qsoAllowance: 2 };

let seq = 0;
/** A contact at T0 + `hour` hours, received `delay` hours later (null: organiser load, exempt). */
function q(hour: number, delay: number | null): EngineQso {
  seq++;
  const at = WINDOW.start + hour * HOUR;
  return {
    fingerprint: `F${seq}`,
    workedCallsign: `DL${seq}AA`,
    qsoAt: at,
    band: '20m',
    locator: 'JO20',
    mode: 'FT8',
    receivedAt: delay === null ? null : at + delay * HOUR,
  };
}

const run = (qsos: EngineQso[], r: GameRules = rules) => computePlayerResult({ qsos, rules: r, fleet: [], window: WINDOW });

describe('upload deadline', () => {
  it('ignores contacts received after the deadline, before the allowance cap', () => {
    // The first two contacts are late; with allowance 2 the on-time third and fourth still count.
    const r = run([q(1, 30), q(2, 25), q(3, 1), q(4, 24)]);
    expect(r).toMatchObject({ lateUploads: 2, eligibleQsos: 2, consumedQsos: 2 });
    expect(r.outcomes.map((o) => o.fingerprint)).toEqual([expect.any(String), expect.any(String)]);
    expect(r.outcomes[0]!.qsoAt).toBe(WINDOW.start + 3 * HOUR);
  });

  it('counts exactly on the deadline, and exempts organiser loads', () => {
    expect(run([q(1, 24)]).lateUploads).toBe(0);
    expect(run([q(1, null)])).toMatchObject({ lateUploads: 0, consumedQsos: 1 });
  });

  it('changes nothing when the month has no deadline', () => {
    expect(run([q(1, 500)], { ...DEFAULT_RULES })).toMatchObject({ lateUploads: 0, consumedQsos: 1 });
  });

  it('validates the rule', () => {
    expect(() => validateRules({ ...DEFAULT_RULES, uploadWithinHours: 24 })).not.toThrow();
    expect(() => validateRules({ ...DEFAULT_RULES, uploadWithinHours: 0 })).toThrow(/uploadWithinHours/);
    expect(() => validateRules({ ...DEFAULT_RULES, uploadWithinHours: 721 })).toThrow(/uploadWithinHours/);
    expect(() => validateRules({ ...DEFAULT_RULES, uploadWithinHours: 1.5 })).toThrow(/uploadWithinHours/);
  });
});
