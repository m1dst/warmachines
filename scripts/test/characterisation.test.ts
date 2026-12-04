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

/** Accepted differences: the snapshot value at `path` becomes `expected`. Empty until stage 1. */
export const ACCEPTED: Override[] = [];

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
