/**
 * WCAG 2.2 AA contrast for the theme in styles.css (spec 005 FR-530 / T004): every text colour
 * against every surface it is drawn on, including the lightest patch of the camouflage pattern
 * under its veil. Reads the values from the stylesheet itself so palette edits cannot drift.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CERT, TEXT_PAIRS } from './lib/certificate/palette.js';

// Read from disk: Vitest stubs CSS imports (even ?raw), and jsdom's URL breaks new URL(…, import.meta.url).
const css = readFileSync(join(import.meta.dirname, 'styles.css'), 'utf8').replace(/\r\n/g, '\n');
const root = /:root\s*\{([\s\S]*?)\n\}/.exec(css)![1]!;

type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;

function token(name: string): RGB {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\b`).exec(root);
  if (!m) throw new Error(`--${name} is not a #rrggbb token in :root`);
  return hex(m[1]!);
}
function veil(name: string): { rgb: RGB; a: number } {
  const m = new RegExp(`--${name}:\\s*rgba\\((\\d+),\\s*(\\d+),\\s*(\\d+),\\s*([\\d.]+)\\)`).exec(root);
  if (!m) throw new Error(`--${name} is not an rgba() token in :root`);
  return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], a: Number(m[4]) };
}
/** Fill colours of the camouflage SVG in --camo (URL-encoded `#` is %23). */
function camoColours(): RGB[] {
  const value = /--camo:\s*url\(([\s\S]*?)\);/.exec(root)?.[1] ?? '';
  const fills = [...value.matchAll(/fill='%23([0-9a-fA-F]{6})'/g)].map((m) => hex(`#${m[1]}`));
  if (fills.length < 3) throw new Error('--camo should contain at least three fill colours');
  return fills;
}
const over = (top: { rgb: RGB; a: number }, under: RGB): RGB => top.rgb.map((c, i) => top.a * c + (1 - top.a) * under[i]!) as RGB;

function luminance([r, g, b]: RGB): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const surfaces: Record<string, RGB> = {
  bg: token('c-bg'),
  bg2: token('c-bg2'),
  panel: token('c-panel'),
  panel2: token('c-panel2'),
  input: token('c-input'),
};
camoColours().forEach((c, i) => {
  surfaces[`page camo ${i + 1}`] = over(veil('c-veil-page'), c);
  surfaces[`top bar camo ${i + 1}`] = over(veil('c-veil-bar'), c);
});
const all = Object.keys(surfaces);
const solid = ['bg', 'bg2', 'panel', 'panel2'];
const page = all.filter((s) => s.startsWith('page') || s === 'bg');

/** [foreground token, surfaces it appears on, minimum ratio]. */
const pairs: [string, string[], number][] = [
  ['c-text', all, 4.5],
  ['c-muted', all, 4.5],
  ['c-accent', [...solid, ...page], 4.5], // links, card headings, active nav item
  ['c-accent-hover', [...solid, ...page], 4.5],
  ['c-amber', [...solid, ...page], 4.5], // eyebrows, badges, dialog
  ['c-red', solid, 4.5], // destroyed machines, errors
  ['c-red', page, 3], // border of the organiser area's delete group (non-text, spec 020)
  ['c-focus', all, 3], // focus ring (non-text)
];

describe('theme contrast (WCAG 2.2 AA)', () => {
  for (const [fg, on, min] of pairs)
    for (const s of on)
      it(`${fg} on ${s} ≥ ${min}:1`, () => {
        expect(contrast(token(fg), surfaces[s]!)).toBeGreaterThanOrEqual(min);
      });

  it('primary button text on the accent (and its hover) ≥ 4.5:1', () => {
    expect(contrast(token('c-accent-ink'), token('c-accent'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('c-accent-ink'), token('c-accent-hover'))).toBeGreaterThanOrEqual(4.5);
  });

  it("badges, such as an account's labels: text on its own background ≥ 4.5:1 (spec 020)", () => {
    const background = /\n\.badge \{[^}]*background: (#[0-9a-f]{6})/.exec(css)![1]!;
    expect(contrast(token('c-amber'), hex(background))).toBeGreaterThanOrEqual(4.5);
  });

  it('board frame and grid stand out from the sea and land (non-text ≥ 3:1)', () => {
    expect(contrast(token('c-accent'), token('c-sea'))).toBeGreaterThanOrEqual(3);
    expect(contrast(token('c-accent'), token('c-land'))).toBeGreaterThanOrEqual(3);
  });

  it('debrief dispatch paper: ink, muted ink and stamp on paper ≥ 4.5:1 (spec 014)', () => {
    expect(contrast(token('c-paper-ink'), token('c-paper'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('c-paper-muted'), token('c-paper'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('c-paper-stamp'), token('c-paper'))).toBeGreaterThanOrEqual(4.5);
  });

  it('stamps on their dark backing and the mission clock ≥ 4.5:1 (spec 014)', () => {
    // Stamps sit on rgba(20,22,25,0.78) over the board: at worst over the lightest land colour.
    const backing = over({ rgb: [20, 22, 25], a: 0.78 }, token('c-land'));
    for (const c of ['c-red', 'c-amber', 'c-accent']) expect(contrast(token(c), backing)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('c-amber'), token('c-input'))).toBeGreaterThanOrEqual(4.5);
  });

  it('--c-accent-rgb matches --c-accent', () => {
    const m = /--c-accent-rgb:\s*(\d+),\s*(\d+),\s*(\d+)/.exec(root)!;
    expect([Number(m[1]), Number(m[2]), Number(m[3])]).toEqual(token('c-accent'));
  });
});

describe('certificate contrast (spec 016, WCAG 2.2 AA)', () => {
  for (const p of TEXT_PAIRS)
    it(`${p.name} ≥ ${p.large ? 3 : 4.5}:1`, () => {
      expect(contrast(hex(p.text), hex(p.bg))).toBeGreaterThanOrEqual(p.large ? 3 : 4.5);
    });

  it('board symbols stand out from the sea (non-text ≥ 3:1)', () => {
    for (const c of [CERT.hit, CERT.destroyed, CERT.miss, CERT.accent]) expect(contrast(hex(c), hex(CERT.sea))).toBeGreaterThanOrEqual(3);
  });
});

describe('fog contrast (spec 017, WCAG 2.2 AA)', () => {
  /** The densest point of the fog: every layer's peak alpha stacked over the sea. */
  function densest(alphaToken: string, layers: number): RGB {
    const rgb = /--c-fog-rgb:\s*(\d+),\s*(\d+),\s*(\d+)/.exec(root)!;
    const a = Number(new RegExp(`--${alphaToken}:\\s*([\\d.]+)`).exec(root)![1]);
    const fog = { rgb: [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] as RGB, a };
    let under = token('c-sea');
    for (let i = 0; i < layers; i++) under = over(fog, under);
    return under;
  }
  const fogs: [string, RGB][] = [
    ['fog (2 layers)', densest('c-fog-a', 2)],
    ['thick fog (3 layers)', densest('c-fog-thick-a', 3)],
  ];
  for (const [name, under] of fogs) {
    it(`text, locators and the status line on ${name} ≥ 4.5:1`, () => {
      for (const c of ['c-text', 'c-radar-ink']) expect(contrast(token(c), under)).toBeGreaterThanOrEqual(4.5);
    });
    it(`cell symbols and the grid on ${name} ≥ 3:1 (non-text)`, () => {
      for (const c of ['c-amber', 'c-accent', 'c-text']) expect(contrast(token(c), under)).toBeGreaterThanOrEqual(3);
      expect(contrast(hex('#b8dcef'), under)).toBeGreaterThanOrEqual(3); // miss and fired symbols
    });
  }
  it('thick fog is denser than fog', () => {
    expect(luminance(densest('c-fog-thick-a', 3))).toBeGreaterThan(luminance(densest('c-fog-a', 2)));
  });
});

describe('fog handicap badge contrast (spec 018, WCAG 2.2 AA)', () => {
  /** The token a declaration in a rule uses, e.g. `color: var(--c-text)` gives `c-text`. */
  function ruleToken(selector: string, property: string): string {
    const body = new RegExp(`\\n${selector.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`).exec(css)?.[1];
    if (!body) throw new Error(`${selector} is not in styles.css`);
    const m = new RegExp(`(?:^|[;\\s])${property}:\\s*var\\(--([\\w-]+)\\)`).exec(body);
    if (!m) throw new Error(`${selector} has no ${property}: var(--token)`);
    return m[1]!;
  }
  const background = token(ruleToken('.handicap-badge', 'background'));

  it('the badge text on its own background ≥ 4.5:1', () => {
    expect(contrast(token(ruleToken('.handicap-badge', 'color')), background)).toBeGreaterThanOrEqual(4.5);
  });
  it('the fog symbol on the badge ≥ 3:1 (non-text)', () => {
    expect(contrast(token(ruleToken('.handicap-badge__sym', 'stroke')), background)).toBeGreaterThanOrEqual(3);
  });
  it('the handicap banner: text ≥ 4.5:1, link ≥ 4.5:1, fog symbol ≥ 3:1', () => {
    const bg = token(ruleToken('.banner--handicap', 'background'));
    expect(contrast(token(ruleToken('.banner--handicap', 'color')), bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(ruleToken('.banner--handicap a', 'color')), bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(ruleToken('.banner--handicap .handicap-badge__sym', 'stroke')), bg)).toBeGreaterThanOrEqual(3);
  });
});
