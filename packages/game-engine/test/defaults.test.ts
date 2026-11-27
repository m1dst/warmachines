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
