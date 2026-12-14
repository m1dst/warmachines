import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MASK, DEFAULT_RULES, validateRules } from '../src/index.js';

describe('shipped defaults', () => {
  it('default rules are valid and use the reviewed land mask', () => {
    expect(() => validateRules(DEFAULT_RULES)).not.toThrow();
    expect(DEFAULT_MASK.id).toBe('central-europe-v1-land50-v1');
  });
  it('engine default mask is identical to the reviewed config mask', () => {
    const config = JSON.parse(readFileSync(new URL('../../../config/masks/central-europe-v1-land50-v1.json', import.meta.url), 'utf8'));
    expect(DEFAULT_MASK).toEqual(config);
  });
  it('blocks sea-majority squares (North Sea A1, Ligurian Sea D10, Adriatic F9/G10)', () => {
    for (const idx of [0, 93, 85, 96]) expect(DEFAULT_MASK.cells[idx]).toBe('0');
  });
});

describe('modeChoice (spec 019)', () => {
  const phone = ['AM', 'C4FM', 'DIGITALVOICE', 'DMR', 'DSTAR', 'FM', 'FREEDV', 'FT8', 'LSB', 'M17', 'SSB', 'USB', 'VOI'];
  const ok = (extra: object) => () => validateRules({ ...DEFAULT_RULES, ...extra });
  const modeList = (n: number) => Array.from({ length: n }, (_, i) => `X${i}`);

  it('allows a modes list of up to 200 entries', () => {
    expect(ok({ modes: modeList(200) })).not.toThrow();
    expect(ok({ modes: modeList(201) })).toThrow('1 to 200 modes');
  });

  it('accepts a group choice with its expanded modes', () => {
    expect(ok({ modeChoice: ['phone', 'FT8'], modes: phone })).not.toThrow();
    expect(ok({ modeChoice: ['digital', 'CW'], modes: ['CW', 'FT8'] })).not.toThrow(); // members are not checked against the kit
  });

  it('needs a modes list', () => {
    expect(ok({ modeChoice: ['phone'], modes: 'all' })).toThrow('modeChoice needs a list of modes');
    expect(ok({ modeChoice: ['phone'], modes: undefined })).toThrow('modeChoice needs a list of modes');
  });

  it('refuses an empty, long, repeated or groupless choice', () => {
    expect(ok({ modeChoice: [], modes: phone })).toThrow('modeChoice');
    expect(ok({ modeChoice: ['phone', ...modeList(32)], modes: [...phone, ...modeList(32)] })).toThrow('1 to 32');
    expect(ok({ modeChoice: ['phone', 'phone'], modes: phone })).toThrow('must not repeat');
    expect(ok({ modeChoice: ['FT8'], modes: phone })).toThrow('modeChoice must name the group phone or digital');
  });

  it('refuses invalid entries and named modes missing from modes', () => {
    for (const bad of ['Phone', 'other', 'ft8']) expect(ok({ modeChoice: ['phone', bad], modes: phone })).toThrow(`"${bad}"`);
    expect(ok({ modeChoice: ['phone', 'JS8'], modes: phone })).toThrow('modeChoice names JS8, which is not in modes');
  });
});
