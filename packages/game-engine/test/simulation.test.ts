import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, FLEET_PRESETS, generateSyntheticQsos, runSimulation, type SimulationConfig } from '../src/index.js';

const configs: SimulationConfig[] = [100, 250].map((allowance) => ({
  name: `std/${allowance}`,
  allowance,
  fleetPreset: 'standard-14',
  fleet: FLEET_PRESETS['standard-14']!,
  region: DEFAULT_RULES.region,
  mask: DEFAULT_RULES.mask,
}));

describe('simulation', () => {
  const qsos = generateSyntheticQsos({ seed: 'sim-test', stations: 6, months: ['2026-01', '2026-02'] });

  it('generates deterministic synthetic activity', () => {
    expect(generateSyntheticQsos({ seed: 'sim-test', stations: 6, months: ['2026-01', '2026-02'] })).toEqual(qsos);
    expect(qsos.length).toBeGreaterThan(100);
    expect(qsos.every((q) => q.input.mode === 'FT8')).toBe(true);
  });

  it('is reproducible: same inputs and seed give identical reports', () => {
    const a = runSimulation({ qsos, configs, placements: 50, seed: 's' });
    const b = runSimulation({ qsos, configs, placements: 50, seed: 's' });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = runSimulation({ qsos, configs, placements: 50, seed: 't' });
    expect(JSON.stringify(c.configs.map((x) => x.perPlayerMonth))).not.toBe(JSON.stringify(a.configs.map((x) => x.perPlayerMonth)));
  });

  it('reports sane metrics and pseudonymises players', () => {
    const r = runSimulation({ qsos, configs, placements: 30, seed: 's' });
    const [low, high] = r.configs;
    expect(low!.allowance).toBe(100);
    expect(high!.shots.mean).toBeGreaterThanOrEqual(low!.shots.mean);
    expect(high!.consumed.max).toBeLessThanOrEqual(250);
    for (const c of r.configs) {
      expect(c.perPlayerMonth.pFleetCleared).toBeGreaterThanOrEqual(0);
      expect(c.perPlayerMonth.pFleetCleared).toBeLessThanOrEqual(c.perPlayerMonth.pAtLeastOneDestroyed);
      expect(c.coverage).toHaveLength(100);
    }
    expect(r.playerMonths.every((p) => /^P\d{2}$/.test(p.player))).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/M\dS[A-Z]{2}/);
  });
});
