/**
 * Spec 011 (adopt radio-kit), FR-007: War Machines' log reading, normalisation, station
 * resolution, fingerprints, callsign rules, random numbers and fleets give exactly what they gave
 * at 048f1ea (the snapshots in __characterisation__/), through War Machines' own package names.
 *
 * The only allowed differences are the owner's accepted ones, D1 (special-event callsigns) and D2
 * (an "RR73" locator is none), listed one by one in ACCEPTED below
 * (WorkedAll specs/017-war-machines-on-kit/contracts/differences.md). Any other mismatch is a new
 * difference for the owner, not a snapshot to update.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { characterise, INPUTS, OUT_DIR } from './characterisation-core.js';

type Override = { file: string; path: (string | number)[]; expected: unknown; because: 'D1' | 'D2' };

const located = (worked: string, locator: string | null, locatorStatus: string) => ({
  workedCallsign: worked,
  stationCallsign: 'M0TEST',
  operator: null,
  qsoAt: 1803902400,
  band: '20m',
  mode: 'FT8',
  locator,
  locatorStatus,
});
const viaStation = { ok: true, source: 'station_callsign', stationBase: 'M0TEST', stationCallsign: 'M0TEST' };
const accepted = (index: number, worked: string, locator: string | null, locatorStatus: string) => ({
  index,
  ok: true,
  qso: located(worked, locator, locatorStatus),
  station: viaStation,
  fingerprint: `M0TEST|${worked}|20270301T120000|20m|FT8`,
});

/**
 * Accepted differences: the snapshot value at `path` becomes `expected` (stage 1, 2026-12-04).
 * Found by comparing every input; nothing else differs.
 */
export const ACCEPTED: Override[] = [
  // D2: a logged "RR73" (an FT8 sign-off) is no locator, not an off-board square.
  { file: 'normalise-synthetic', path: ['results', 2], expected: accepted(2, 'DL1ABC', null, 'missing'), because: 'D2' },
  { file: 'normalise-synthetic', path: ['results', 3], expected: accepted(3, 'DL1ABC', null, 'missing'), because: 'D2' },
  // D1: special-event callsigns with longer suffixes are accepted.
  { file: 'normalise-synthetic', path: ['results', 42], expected: accepted(42, 'LY100RADIO', 'JO31', 'valid'), because: 'D1' },
  { file: 'normalise-synthetic', path: ['results', 43], expected: accepted(43, '4UNR', 'JO31', 'valid'), because: 'D1' },
  { file: 'callsigns', path: ['results', 17], expected: { call: 'LY100RADIO', normal: 'LY100RADIO', valid: true, base: 'LY100RADIO' }, because: 'D1' },
  { file: 'callsigns', path: ['results', 18], expected: { call: '4UNR', normal: '4UNR', valid: true, base: '4UNR' }, because: 'D1' },
  { file: 'callsigns', path: ['results', 38], expected: { call: 'GB100ABCDEFG', normal: 'GB100ABCDEFG', valid: true, base: 'GB100ABCDEFG' }, because: 'D1' },
];

function setAt(target: unknown, path: (string | number)[], value: unknown): void {
  let cur = target as Record<string | number, unknown>;
  for (const k of path.slice(0, -1)) cur = cur[k] as Record<string | number, unknown>;
  cur[path.at(-1)!] = value;
}

const actual = characterise(readFileSync(INPUTS.adif), readFileSync(INPUTS.callsigns, 'utf8'));

describe('characterisation against 048f1ea (spec 011 FR-007)', () => {
  for (const [name, outputs] of Object.entries(actual))
    it(`${name} is unchanged, apart from the accepted differences`, () => {
      const { capturedAt, ...snapshot } = JSON.parse(readFileSync(new URL(`${name}.json`, OUT_DIR), 'utf8')) as Record<string, unknown>;
      expect(capturedAt).toBe('048f1ea');
      for (const o of ACCEPTED.filter((x) => x.file === name)) setAt(snapshot, o.path, o.expected);
      expect(JSON.parse(JSON.stringify(outputs))).toEqual(snapshot);
    });

  it('each accepted difference is D1 or D2 and names a snapshot', () => {
    for (const o of ACCEPTED) {
      expect(['D1', 'D2']).toContain(o.because);
      expect(Object.keys(actual)).toContain(o.file);
    }
  });
});
