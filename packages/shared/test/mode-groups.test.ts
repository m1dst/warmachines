import { describe, expect, it } from 'vitest';
import { ModeChoiceError, describeModes, expandModeChoice, groupCoverage, modeGroupMembers, modesLabel, parseModeChoice } from '../src/index.js';

const sortedUnique = (xs: readonly string[]) => [...new Set(xs)].sort();

describe('expandModeChoice (spec 019)', () => {
  it('expands phone and keeps a named mode', () => {
    const r = expandModeChoice(['phone', 'FT8']);
    expect(r.modeChoice).toEqual(['phone', 'FT8']);
    expect(r.modes).toEqual(sortedUnique([...modeGroupMembers('phone'), 'FT8']));
  });

  it('drops a named mode the chosen group covers', () => {
    const r = expandModeChoice(['digital', 'FT8']);
    expect(r.modeChoice).toEqual(['digital']);
    expect(r.modes).toEqual(sortedUnique(modeGroupMembers('digital')));
  });

  it('gives the same modes whatever the order, and keeps the order of the choice', () => {
    const a = expandModeChoice(['phone', 'FT8']);
    const b = expandModeChoice(['FT8', 'phone']);
    expect(b.modes).toEqual(a.modes);
    expect(b.modeChoice).toEqual(['FT8', 'phone']);
  });

  it('keeps phone, digital and CW together', () => {
    const r = expandModeChoice(['phone', 'digital', 'CW']);
    expect(r.modeChoice).toEqual(['phone', 'digital', 'CW']);
    expect(r.modes).toEqual(sortedUnique([...modeGroupMembers('phone'), ...modeGroupMembers('digital'), 'CW']));
  });

  it('leaves a list without a group exactly as today', () => {
    expect(expandModeChoice(['FT8', 'FT4'])).toEqual({ modes: ['FT8', 'FT4'] });
    expect(expandModeChoice(['SSB'])).toEqual({ modes: ['SSB'] });
  });

  it('never counts picture modes through a group', () => {
    const r = expandModeChoice(['phone', 'digital']);
    for (const m of ['SSTV', 'ATV', 'FAX']) expect(r.modes).not.toContain(m);
  });
});

describe('parseModeChoice (spec 019)', () => {
  it('reads all on its own', () => {
    expect(parseModeChoice('all')).toBe('all');
    expect(parseModeChoice('  ALL ')).toBe('all');
  });

  it('reads group words in any case', () => {
    expect(parseModeChoice('phone')).toEqual(['phone']);
    expect(parseModeChoice('Phone')).toEqual(['phone']);
    expect(parseModeChoice('PHONE')).toEqual(['phone']);
    expect(parseModeChoice('Digital')).toEqual(['digital']);
  });

  it('reads cw as the mode CW', () => {
    expect(parseModeChoice('cw')).toEqual(['CW']);
    expect(parseModeChoice('Phone,cw')).toEqual(['phone', 'CW']);
  });

  it('upper-cases and trims modes, drops repeats and empty entries', () => {
    expect(parseModeChoice(' ft8 , FT4,,ft8 ')).toEqual(['FT8', 'FT4']);
    expect(parseModeChoice('phone,PHONE,FT8')).toEqual(['phone', 'FT8']);
  });

  it('accepts SSTV and other words as named modes', () => {
    expect(parseModeChoice('SSTV')).toEqual(['SSTV']);
    expect(parseModeChoice('PICTURES')).toEqual(['PICTURES']);
  });

  it('refuses all combined with anything else', () => {
    expect(() => parseModeChoice('all,phone')).toThrow(ModeChoiceError);
    expect(() => parseModeChoice('all,phone')).toThrow('"all" cannot be combined with groups or modes; use "all" on its own.');
  });

  it('refuses the reserved words other and picture', () => {
    expect(() => parseModeChoice('other')).toThrow(
      'Unknown group "other"; the groups are phone and digital (CW is a mode). Name other modes one by one, e.g. SSTV.',
    );
    expect(() => parseModeChoice('picture')).toThrow('Unknown group "picture"');
    expect(() => parseModeChoice('Picture')).toThrow('Unknown group "picture"');
  });

  it('refuses an empty list and a malformed mode', () => {
    expect(() => parseModeChoice('')).toThrow(ModeChoiceError);
    expect(() => parseModeChoice(' , ')).toThrow(ModeChoiceError);
    expect(() => parseModeChoice('F T8')).toThrow(ModeChoiceError);
  });
});

describe('wording (spec 019)', () => {
  const month = (choice: string[]) => expandModeChoice(choice);

  it('describes groups in words', () => {
    expect(describeModes(month(['phone']))).toBe('phone');
    expect(describeModes(month(['digital']))).toBe('digital modes');
    expect(describeModes(month(['phone', 'FT8']))).toBe('phone and FT8');
    expect(describeModes(month(['digital', 'CW']))).toBe('digital modes and CW');
    expect(describeModes(month(['phone', 'digital', 'CW']))).toBe('phone, digital modes and CW');
  });

  it('describes a change-history list with tokens', () => {
    expect(describeModes({ modes: ['phone'] })).toBe('phone');
    expect(describeModes({ modes: ['SSB'] })).toBe('SSB');
  });

  it('labels a rule as a sentence', () => {
    expect(modesLabel(month(['phone']))).toBe('Phone only');
    expect(modesLabel(month(['digital', 'CW']))).toBe('Digital modes and CW only');
    expect(modesLabel(month(['phone', 'FT8']))).toBe('Phone and FT8 only');
    expect(modesLabel({ modes: 'all' })).toBe('Any mode');
    expect(modesLabel({ modes: ['FT8', 'FT4'] })).toBe('FT8 and FT4 only');
    expect(modesLabel({})).toBe('FT8 only');
  });

  it('says what each group covers', () => {
    expect(groupCoverage('phone')).toBe('SSB, AM, FM and digital voice (D-STAR, DMR, C4FM, FreeDV, M17)');
    expect(groupCoverage('digital')).toBe('data modes such as FT8, FT4, JS8, RTTY, PSK31 and Olivia');
  });

  it('describes named lists exactly as before', () => {
    expect(describeModes({ modes: 'all' })).toBe('any mode');
    expect(describeModes({})).toBe('FT8');
    expect(describeModes({ modes: ['FT8', 'FT4', 'CW'] })).toBe('FT8, FT4 and CW');
  });
});
