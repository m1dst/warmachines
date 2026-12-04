/**
 * Spec 011 (adopt radio-kit): the characterisation computation, shared by the capture script
 * (scripts/characterise-shared.ts) and the comparison test (characterisation.test.ts). It reaches
 * the code only through War Machines' package names, so after stage 1 it proves the re-exports
 * from the kit give what War Machines' own code gave. Synthetic inputs only.
 */
import { parseAdif, recordToQsoInput } from '@war-machines/adif-parser';
import { DEFAULT_RULES, generateFleet, Prng } from '@war-machines/game-engine';
import { baseCallsign, isValidCallsign, normalizeCallsign, normalizeQso, qsoFingerprint, resolveStation, type QsoInput } from '@war-machines/shared';

export const OUT_DIR = new URL('./__characterisation__/', import.meta.url);
export const INPUTS = {
  adif: new URL('../../tests/fixtures/adif/edge-cases.adi', import.meta.url),
  callsigns: new URL('./fixtures/callsigns.txt', import.meta.url),
};

/** The player every QSO is resolved for (the edge-case log's station), with one alias. */
export const PLAYER = { callsign: 'M0TEST', aliases: ['GB0TST'] } as const;
export const PRNG_SEEDS = ['a', '2027-03', 'war-machines'] as const;
export const FLEET_SEED = '2027-03';

/** Synthetic QSOs that vary one field at a time: locators (including "RR73"), modes, bands, times, stations. */
export function syntheticRecords(): QsoInput[] {
  const base: QsoInput = { call: 'DL1ABC', date: '20270301', time: '1200', mode: 'FT8', band: '20m', station: 'M0TEST', grid: 'JO31' };
  const out: QsoInput[] = [];
  for (const grid of ['JO31', 'jo31ab', 'RR73', 'rr73', 'RR72', 'AA00', 'IO91WM', 'IO91wm12', 'ZZ99', 'JO3', '', 'R R73', 'RR73XX'])
    out.push({ ...base, grid });
  for (const [mode, submode] of [
    ['FT8', undefined],
    ['ft8', undefined],
    ['MFSK', 'FT4'],
    ['MFSK', 'FT8'],
    ['DATA', 'FT8'],
    ['CW', undefined],
    ['', undefined],
  ] as const)
    out.push({ ...base, mode, ...(submode ? { submode } : {}) });
  for (const band of ['20m', '20M', '2m', '70cm', '13cm', '630m', 'nonsense', '']) out.push({ ...base, band });
  for (const [date, time] of [
    ['20270301', '000000'],
    ['20270301', '235959'],
    ['20270229', '1200'],
    ['20280229', '1200'],
    ['2027031', '1200'],
    ['20270301', '2400'],
    ['20270301', '12'],
  ] as const)
    out.push({ ...base, date, time });
  for (const s of [
    { station: 'GB0TST' },
    { station: 'M1T', operator: 'M0TEST' },
    { station: 'M1T' },
    { station: 'M0TEST/P' },
    { station: '' },
    { operator: 'GB0TST' },
    {},
  ])
    out.push({ call: base.call, date: base.date, time: base.time, mode: base.mode, band: base.band, grid: base.grid, ...s });
  for (const call of ['LY100RADIO', '4UNR', 'GB2RS', 'g4abc', 'G4ABC/P', 'F/G4ABC', '1234', '']) out.push({ ...base, call });
  return out;
}

function normalise(inputs: QsoInput[]) {
  return inputs.map((input, index) => {
    const n = normalizeQso(input);
    if (!n.ok) return { index, ok: false as const, reason: n.reason };
    const station = resolveStation(n.qso, PLAYER);
    return { index, ok: true as const, qso: n.qso, station, fingerprint: station.ok ? qsoFingerprint(n.qso, station.stationBase) : null };
  });
}

/** Every snapshot, by file name. */
export function characterise(adif: Uint8Array, callsignsText: string) {
  const parsed = parseAdif(adif);
  const records = parsed.records.map((r) => recordToQsoInput(r));
  const calls = callsignsText.split('\n').slice(0, -1);
  const synthetic = syntheticRecords();
  return {
    'adif-edge-cases': { input: 'tests/fixtures/adif/edge-cases.adi', parsed, qsoInputs: records },
    'normalise-edge-cases': { input: 'tests/fixtures/adif/edge-cases.adi', player: PLAYER, results: normalise(records) },
    'normalise-synthetic': { input: 'syntheticRecords()', player: PLAYER, records: synthetic, results: normalise(synthetic) },
    callsigns: {
      input: 'scripts/test/fixtures/callsigns.txt',
      results: calls.map((call) => {
        const normal = normalizeCallsign(call);
        return { call, normal, valid: isValidCallsign(normal), base: baseCallsign(normal) };
      }),
    },
    prng: {
      input: PRNG_SEEDS,
      results: Object.fromEntries(
        PRNG_SEEDS.map((seed) => {
          const p = new Prng(seed);
          return [seed, Array.from({ length: 1000 }, () => p.nextUint32())];
        }),
      ),
    },
    fleet: { input: { seed: FLEET_SEED, rules: 'DEFAULT_RULES' }, fleet: generateFleet(FLEET_SEED, DEFAULT_RULES) },
  };
}
