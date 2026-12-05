import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAdif, recordToQsoInput } from '@sdarc/radio-kit/adif';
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

  it('applies mode, station identity and duplicate rules', () => {
    const { accepted, rejected } = prepareQsos(
      parsed.records.map((r) => recordToQsoInput(r)),
      { callsign: 'M0TEST', aliases: [] },
    );
    expect(accepted.map((q) => q.workedCallsign)).toEqual(['OH2XO', 'DL1ABC', 'F4XYZ', 'I2ABC', 'S51AA', 'OK1AB', 'W1AW', 'HA5XX', 'SP3AB', 'PA0AB']);
    expect(accepted.map((q) => q.mode)).toEqual(['FT8', 'FT8', 'FT8', 'FT8', 'FT4', 'SSB', 'FT8', 'FT8', 'FT8', 'FT8']);
    expect(rejected).toEqual([{ index: 8, reason: 'STATION_MISMATCH' }]);
    expect(accepted.find((q) => q.workedCallsign === 'I2ABC')).toMatchObject({ band: '20m', stationSource: 'assumed' });
    expect(accepted.find((q) => q.workedCallsign === 'HA5XX')).toMatchObject({ band: '15m', stationSource: 'operator' });
    expect(accepted.find((q) => q.workedCallsign === 'F4XYZ')!.locator).toBeNull();
    const nov = accepted.filter((q) => q.monthId === '2026-11');
    // Default rules count every mode (the FT4 JN76 and SSB JO70 contacts add two shots) and ignore
    // contacts without a locator (F4XYZ: reported as missing, but not eligible).
    const all = computePlayerResult({ qsos: nov, rules: DEFAULT_RULES, fleet: [], window: monthWindow('2026-11')! });
    expect(all).toMatchObject({ eligibleQsos: 8, missingLocator: 1, outOfBoard: 2, uniqueShots: 6 });
    // A snapshot without `modes`/`locatorRequired` (games created before 2026-11-27) keeps the old rules.
    const { modes: _modes, locatorRequired: _lr, ...legacyRules } = DEFAULT_RULES;
    const legacy = computePlayerResult({ qsos: nov, rules: legacyRules, fleet: [], window: monthWindow('2026-11')! });
    expect(legacy).toMatchObject({ eligibleQsos: 7, missingLocator: 1, outOfBoard: 2, uniqueShots: 4 });
    expect(earliestPerMonth(accepted, 2).map((q) => q.workedCallsign)).toEqual(['OH2XO', 'DL1ABC', 'SP3AB']);
  });
});
