import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAdif, recordToQsoInput } from '@war-machines/adif-parser';
import { DEFAULT_RULES, computePlayerResult, earliestPerMonth, prepareQsos } from '../src/index.js';
import { monthWindow } from '@war-machines/shared';

describe('ADIF edge-case fixture end-to-end through the engine', () => {
  const bytes = new Uint8Array(readFileSync(new URL('../../../tests/fixtures/adif/edge-cases.adi', import.meta.url)));
  const parsed = parseAdif(bytes);

  it('parses 12 complete records and reports the truncated last one', () => {
    expect(parsed.records).toHaveLength(12);
    expect(parsed.errors.map((e) => e.code)).toEqual(['MISSING_EOR']);
    expect(parsed.records[11]!.NAME).toBe('Jürgen');
  });

  it('applies FT8, station identity and duplicate rules', () => {
    const { accepted, rejected } = prepareQsos(parsed.records.map(recordToQsoInput), { callsign: 'M0TEST', aliases: [] });
    expect(accepted.map((q) => q.workedCallsign)).toEqual(['OH2XO', 'DL1ABC', 'F4XYZ', 'I2ABC', 'W1AW', 'HA5XX', 'SP3AB', 'PA0AB']);
    expect(rejected).toEqual([
      { index: 4, reason: 'NOT_FT8' },
      { index: 5, reason: 'NOT_FT8' },
      { index: 8, reason: 'STATION_MISMATCH' },
    ]);
    expect(accepted.find((q) => q.workedCallsign === 'I2ABC')).toMatchObject({ band: '20m', stationSource: 'assumed' });
    expect(accepted.find((q) => q.workedCallsign === 'HA5XX')).toMatchObject({ band: '15m', stationSource: 'operator' });
    expect(accepted.find((q) => q.workedCallsign === 'F4XYZ')!.locator).toBeNull();
    const nov = accepted.filter((q) => q.monthId === '2026-11');
    const r = computePlayerResult({ qsos: nov, rules: DEFAULT_RULES, fleet: [], window: monthWindow('2026-11')! });
    expect(r).toMatchObject({ eligibleQsos: 7, missingLocator: 1, outOfBoard: 2, uniqueShots: 4 });
    expect(earliestPerMonth(accepted, 2).map((q) => q.workedCallsign)).toEqual(['OH2XO', 'DL1ABC', 'SP3AB']);
  });
});
