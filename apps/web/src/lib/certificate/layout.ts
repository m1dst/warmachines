/**
 * Certificate layout (spec 016, research R6 and R11): one pure function places every element of the
 * certificate on an A4 landscape page of 2970 by 2100 units (0.1 mm). The SVG renderer draws it on
 * screen; the same SVG becomes the PNG and the PDF image; the text elements also become the PDF's
 * invisible text layer. No browser APIs: text widths come from the bundled fonts' metrics.
 */
import type { Achievement, CertificateResponse, Medal, PublicGameRules } from '@war-machines/shared';
import { earlyEndAt, modesLabel, placing } from '@war-machines/shared';
import { qrMatrix } from '@sdarc/radio-kit/qr';
import { METRICS, type Face } from './metrics.js';
import { CERT } from './palette.js';

export const PAGE = { w: 2970, h: 2100 } as const;

export type Anchor = 'start' | 'middle' | 'end';

export interface TextEl {
  k: 'text';
  x: number;
  /** Baseline. */
  y: number;
  text: string;
  face: Face;
  size: number;
  fill: string;
  anchor: Anchor;
  /** Width available; the renderer squeezes the text to fit when `fit` is set. */
  box: number;
  fit: boolean;
  /** Extra space between letters, in units. */
  spacing?: number;
  /** Rotation in degrees about (x, y). */
  rotate?: number;
  opacity?: number;
}
export type El =
  | TextEl
  | {
      k: 'rect';
      x: number;
      y: number;
      w: number;
      h: number;
      fill?: string;
      stroke?: string;
      sw?: number;
      rx?: number;
      opacity?: number;
      dash?: string;
      rotate?: { a: number; cx: number; cy: number };
    }
  | { k: 'path'; d: string; fill?: string; stroke?: string; sw?: number; opacity?: number; dash?: string; rotate?: { a: number; cx: number; cy: number } }
  | { k: 'circle'; cx: number; cy: number; r: number; fill?: string; stroke?: string; sw?: number }
  | { k: 'camo'; x: number; y: number; w: number; h: number }
  | { k: 'logo'; x: number; y: number; w: number; h: number }
  | { k: 'qr'; x: number; y: number; size: number; modules: boolean[][] };

export type FleetCheck = { state: 'verified'; committedAt: string } | { state: 'unrevealed' } | { state: 'failed'; reason: string } | { state: 'checking' };

export interface LayoutInput {
  cert: CertificateResponse;
  clubName: string;
  /** The club has a logo: it is drawn as a seal in the footer's "Issued by" panel. */
  hasLogo: boolean;
  /** Site origin for the printed link and QR code, e.g. "https://wm.example". */
  origin: string;
  /** ISO time the certificate was produced (shown in the footer). */
  producedAt: string;
  fleetCheck: FleetCheck;
}

export interface Layout {
  elements: El[];
  /** Every fact on the certificate as label and value, for the text details list. */
  facts: { label: string; value: string }[];
}

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

/** Width of `text` in units at `size`, from the bundled font metrics. */
export function textWidth(text: string, face: Face, size: number, spacing = 0): number {
  const m = METRICS[face];
  let w = 0;
  for (const ch of text) w += m.widths[ch.codePointAt(0)!] ?? m.fallback;
  return w * size + spacing * Math.max(0, [...text].length - 1);
}

/** Splits `text` into lines no wider than `max`; a single word wider than `max` stays on its own line. */
export function wrap(text: string, face: Face, size: number, max: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && textWidth(next, face, size) > max) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function text(x: number, y: number, s: string, face: Face, size: number, fill: string, anchor: Anchor, box: number, extra: Partial<TextEl> = {}): TextEl {
  return { k: 'text', x, y, text: s, face, size, fill, anchor, box, fit: textWidth(s, face, size, extra.spacing ?? 0) > box, ...extra };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "3 Nov 2026" (UTC). */
export function day(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
/** "3 Nov 2026 14:32 UTC". */
export function dayTime(iso: string): string {
  const d = new Date(iso);
  return `${day(iso)} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
}
/** The battle's dates: its end is exclusive, so the last day shown is the day before. */
export function battleDates(startsAt: string, endsAt: string): string {
  const last = new Date(Date.parse(endsAt) - 1000).toISOString();
  return `${day(startsAt)} to ${day(last)} UTC`;
}

export const ACHIEVEMENT_NAMES: Record<Achievement, string> = {
  first_destroyed: 'First machine destroyed',
  three_destroyed: 'Three machines destroyed',
  fleet_destroyed: 'Entire fleet destroyed',
};
export const MEDAL_NAMES: Record<Medal, string> = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };

/** Short names of the battle's playing options, as on the Game options page. */
export function optionLabels(rules: PublicGameRules): string[] {
  const out: string[] = [];
  if (rules.hitMode === 'team') out.push('Team game');
  else if (rules.hitMode === 'shared') out.push('First come, first served');
  if ((rules.armour ?? 1) > 1) out.push(`Armour ${rules.armour}`);
  if (rules.hideFleet) out.push('Hidden fleet');
  if (rules.uploadWithinHours) out.push(`Upload within ${rules.uploadWithinHours} hours`);
  // A month counting mode groups reads in words (spec 019); other months as they always have.
  out.push(rules.modeChoice ? modesLabel(rules) : rules.modes === 'all' ? 'Any mode' : `${(rules.modes ?? ['FT8']).join(', ')} only`);
  if (Array.isArray(rules.bands)) out.push(`${rules.bands.join(', ')} only`);
  out.push(`${rules.qsoAllowance} QSOs`);
  if (rules.locatorRequired) out.push('Locator required');
  return out;
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

const PAPER = { x: 150, y: 345, w: 2670, h: 1295 } as const;
const FOOT = { x: 150, y: 1670, w: 2670, h: 340 } as const;

export function layoutCertificate(input: LayoutInput): Layout {
  const { cert, clubName } = input;
  const g = cert.game;
  const els: El[] = [];
  const facts: Layout['facts'] = [];
  const fact = (label: string, value: string) => facts.push({ label, value });

  frame(els, input);

  // Citation, on dispatch paper.
  const cx = PAPER.x + PAPER.w / 2;
  els.push({ k: 'rect', x: PAPER.x, y: PAPER.y, w: PAPER.w, h: PAPER.h, fill: CERT.paper, rx: 12 });
  els.push({ k: 'rect', x: PAPER.x + 18, y: PAPER.y + 18, w: PAPER.w - 36, h: PAPER.h - 36, stroke: CERT.inkMuted, sw: 3, rx: 6 });
  els.push(text(cx, PAPER.y + 112, 'CERTIFICATE OF SERVICE', 'display', 78, CERT.ink, 'middle', 1800, { spacing: 10 }));
  stencilRules(els, cx, PAPER.y + 85, textWidth('CERTIFICATE OF SERVICE', 'display', 78, 10));
  els.push(text(cx, PAPER.y + 185, 'This certifies that', 'body', 42, CERT.inkMuted, 'middle', 1200));
  els.push(text(cx, PAPER.y + 355, cert.callsign, 'display', 170, CERT.ink, 'middle', 1900));
  els.push({ k: 'path', d: `M${cx - 620} ${PAPER.y + 392}H${cx + 620}`, stroke: CERT.accentDeep, sw: 5 });
  const where = `served in the battle of ${g.name} (${battleDates(g.startsAt, g.endsAt)})`;
  const how = `on the ${g.rules.region.name} board and placed ${placing(cert.rank, cert.operators, cert.tied)}`;
  els.push(text(cx, PAPER.y + 460, where, 'body', 44, CERT.ink, 'middle', 2300));
  els.push(text(cx, PAPER.y + 518, how, 'bold', 44, CERT.ink, 'middle', 2300));
  fact('Callsign', cert.callsign);
  fact('Battle', g.name);
  fact('Dates', battleDates(g.startsAt, g.endsAt));
  fact('Board area', g.rules.region.name);
  fact('Placing', placing(cert.rank, cert.operators, cert.tied));
  // Spec 018: the fog handicap the player had at finalisation, openly, under the placing. It shares
  // the note's line when the battle has a note too.
  const handicap = cert.handicap ? `Played under a ${cert.handicap === 'thick' ? 'thick fog' : 'fog'} handicap` : null;
  const note = battleNote(cert);
  const line = handicap && note ? `${handicap}. ${note}` : (handicap ?? note);
  if (line) els.push(text(cx, PAPER.y + 566, line, 'body', 32, CERT.inkMuted, 'middle', 2300));
  if (handicap) fact('Handicap', handicap);
  if (note) fact('Note', note);

  stats(els, fact, cert);
  honours(els, fact, cert);
  battleLog(els, fact, cert);
  board(els, fact, cert);
  verification(els, fact, input);

  // Footer: issued by, with the club's logo as a seal on a light plate when the club has one.
  let tx = FOOT.x + 40;
  let tw = 760;
  if (input.hasLogo) {
    const ps = 280;
    const px = FOOT.x + 30;
    const py = FOOT.y + (FOOT.h - ps) / 2;
    els.push({ k: 'rect', x: px, y: py, w: ps, h: ps, fill: CERT.paper, rx: 12, stroke: CERT.accent, sw: 4 });
    els.push({ k: 'logo', x: px + 18, y: py + 18, w: ps - 36, h: ps - 36 });
    tx = px + ps + 36;
    tw = FOOT.x + 810 - tx;
  }
  els.push(text(tx, FOOT.y + 70, 'ISSUED BY', 'bold', 26, CERT.accent, 'start', tw, { spacing: 6 }));
  els.push(text(tx, FOOT.y + 140, clubName, 'bold', 46, CERT.light, 'start', tw));
  els.push({ k: 'path', d: `M${tx} ${FOOT.y + 175}H${tx + tw}`, stroke: CERT.accent, sw: 3 });
  els.push(text(tx, FOOT.y + 225, `Produced on ${day(input.producedAt)} UTC`, 'body', 28, CERT.light, 'start', tw));
  els.push(text(tx, FOOT.y + 275, 'War Machines - an amateur radio battle', 'body', 26, CERT.light, 'start', tw, { opacity: 0.85 }));
  fact('Issued by', clubName);
  fact('Produced on', `${day(input.producedAt)} UTC`);

  return { elements: els, facts };
}

function battleNote(cert: CertificateResponse): string | null {
  const g = cert.game;
  if (g.replacesGameId) return `This battle replaced an earlier game on ${dayTime(g.startsAt)}.`;
  if (g.endedEarly) return `This battle ended early on ${dayTime(earlyEndAt(g))}.`;
  return null;
}

function stencilRules(els: El[], cx: number, y: number, titleWidth: number) {
  const half = titleWidth / 2 + 40;
  for (const s of [-1, 1]) {
    const a = cx + s * half;
    const b = cx + s * (half + 380);
    els.push({ k: 'path', d: `M${a} ${y - 10}H${b}M${a} ${y + 6}H${b}`, stroke: CERT.accentDeep, sw: 6 });
    els.push({ k: 'path', d: `M${b} ${y - 26}L${b + s * 30} ${y - 2}L${b} ${y + 22}Z`, fill: CERT.accentDeep });
  }
}

/** The gunmetal frame: camo margin, engraved borders, rivets, corner brackets, header and footer plates. */
function frame(els: El[], input: LayoutInput) {
  els.push({ k: 'rect', x: 0, y: 0, w: PAGE.w, h: PAGE.h, fill: CERT.ground });
  els.push({ k: 'camo', x: 0, y: 0, w: PAGE.w, h: PAGE.h });
  els.push({ k: 'rect', x: 40, y: 40, w: PAGE.w - 80, h: PAGE.h - 80, stroke: CERT.accent, sw: 8, rx: 18 });
  els.push({ k: 'rect', x: 66, y: 66, w: PAGE.w - 132, h: PAGE.h - 132, stroke: CERT.accentDeep, sw: 4, rx: 10 });
  for (const [x, y] of [
    [92, 92],
    [PAGE.w - 92, 92],
    [92, PAGE.h - 92],
    [PAGE.w - 92, PAGE.h - 92],
    [PAGE.w / 2, 92],
    [PAGE.w / 2, PAGE.h - 92],
  ] as const) {
    els.push({ k: 'circle', cx: x, cy: y, r: 13, fill: CERT.accentDeep, stroke: CERT.accent, sw: 3 });
    els.push({ k: 'circle', cx: x - 3, cy: y - 3, r: 4, fill: CERT.accent });
  }
  // Header plate.
  els.push({ k: 'rect', x: 150, y: 95, w: PAGE.w - 300, h: 225, fill: CERT.ground, rx: 10, stroke: CERT.accentDeep, sw: 3 });
  emblem(els, 270, 207, 92);
  const cx = PAGE.w / 2;
  // The club's name above the title, unless the club is simply called War Machines.
  if (input.clubName.trim().toUpperCase() !== 'WAR MACHINES')
    els.push(text(cx, 168, input.clubName.toUpperCase(), 'bold', 44, CERT.light, 'middle', 1900, { spacing: 8 }));
  els.push(text(cx, 290, 'WAR MACHINES', 'display', 118, CERT.accent, 'middle', 1900, { spacing: 14 }));
  emblem(els, PAGE.w - 270, 207, 92);
  // Corner brackets on the paper.
  const L = 70;
  for (const [x, y, sx, sy] of [
    [PAPER.x - 22, PAPER.y - 22, 1, 1],
    [PAPER.x + PAPER.w + 22, PAPER.y - 22, -1, 1],
    [PAPER.x - 22, PAPER.y + PAPER.h + 22, 1, -1],
    [PAPER.x + PAPER.w + 22, PAPER.y + PAPER.h + 22, -1, -1],
  ] as const)
    els.push({ k: 'path', d: `M${x} ${y + sy * L}V${y}H${x + sx * L}`, stroke: CERT.accent, sw: 9 });
  // Footer plate.
  els.push({ k: 'rect', x: FOOT.x, y: FOOT.y, w: FOOT.w, h: FOOT.h, fill: CERT.groundDeep, rx: 10, stroke: CERT.accentDeep, sw: 3 });
}

/** The War Machines emblem: a gunsight roundel. */
export function emblem(els: El[], cx: number, cy: number, r: number) {
  els.push({ k: 'circle', cx, cy, r, fill: CERT.groundDeep, stroke: CERT.accent, sw: 7 });
  els.push({ k: 'circle', cx, cy, r: r * 0.62, stroke: CERT.accent, sw: 5 });
  els.push({ k: 'circle', cx, cy, r: r * 0.14, fill: CERT.accent });
  els.push({
    k: 'path',
    d: `M${cx - r * 1.15} ${cy}H${cx - r * 0.3}M${cx + r * 0.3} ${cy}H${cx + r * 1.15}M${cx} ${cy - r * 1.15}V${cy - r * 0.3}M${cx} ${cy + r * 0.3}V${cy + r * 1.15}`,
    stroke: CERT.accent,
    sw: 6,
  });
}

function stats(els: El[], fact: (l: string, v: string) => void, cert: CertificateResponse) {
  const accuracy = cert.uniqueShots ? Math.round((100 * cert.hits) / cert.uniqueShots) : 0;
  const used = cert.qsosToFinalScore ?? cert.consumedQsos;
  const plates: { label: string; value: string; sub: string }[] = [
    { label: 'POINTS', value: String(cert.score), sub: cert.clubAverage !== null ? `club average ${cert.clubAverage}` : 'final score' },
    { label: 'ACCURACY', value: `${accuracy}%`, sub: `${cert.hits} hits from ${cert.uniqueShots} shots` },
    {
      label: 'MACHINES DESTROYED',
      value: `${cert.machinesDestroyed} of ${cert.fleetSize}`,
      sub: cert.machinesDestroyed === cert.fleetSize && cert.fleetSize > 0 ? 'the whole fleet' : 'machines',
    },
    {
      label: 'CONTACTS USED',
      value: `${used} of ${cert.game.rules.qsoAllowance}`,
      sub: cert.qsosToFinalScore !== null ? 'to reach the final score' : 'counting contacts',
    },
  ];
  const w = 600;
  const gap = 40;
  const x0 = PAPER.x + (PAPER.w - (4 * w + 3 * gap)) / 2;
  const y = PAPER.y + 600;
  plates.forEach((p, i) => {
    const x = x0 + i * (w + gap);
    els.push({ k: 'rect', x, y, w, h: 175, fill: CERT.plate, rx: 8, stroke: CERT.plateLine, sw: 3 });
    for (const rx of [x + 18, x + w - 18]) els.push({ k: 'circle', cx: rx, cy: y + 18, r: 6, fill: CERT.plateLine });
    els.push(text(x + w / 2, y + 48, p.label, 'bold', 27, CERT.accent, 'middle', w - 60, { spacing: 5 }));
    els.push(text(x + w / 2, y + 122, p.value, 'display', 70, CERT.light, 'middle', w - 40));
    els.push(text(x + w / 2, y + 158, p.sub, 'body', 26, CERT.light, 'middle', w - 40));
  });
  fact('Points', cert.clubAverage !== null ? `${cert.score} (club average ${cert.clubAverage})` : String(cert.score));
  fact('Accuracy', `${accuracy}% (${cert.hits} hits from ${cert.uniqueShots} shots)`);
  fact('Machines destroyed', `${cert.machinesDestroyed} of ${cert.fleetSize}`);
  fact('Contacts used', `${used} of ${cert.game.rules.qsoAllowance}`);
}

const LOWER_Y = PAPER.y + 830;
const COL = { honours: { x: 200, w: 820 }, log: { x: 1060, w: 840 }, board: { x: 1940, w: 830 } } as const;

function heading(els: El[], x: number, w: number, s: string) {
  els.push(text(x, LOWER_Y, s, 'bold', 28, CERT.ink, 'start', w, { spacing: 6 }));
  els.push({ k: 'path', d: `M${x} ${LOWER_Y + 16}H${x + w}`, stroke: CERT.inkMuted, sw: 2 });
}

function honours(els: El[], fact: (l: string, v: string) => void, cert: CertificateResponse) {
  const { x, w } = COL.honours;
  heading(els, x, w, 'HONOURS');
  // The medal band: ribbon starts clear of the heading rule, the disc sits beside its name.
  let y = LOWER_Y + 44;
  if (cert.medal) {
    const cx = x + 80;
    medal(els, cx, y + 136, cert.medal);
    const name = `${MEDAL_NAMES[cert.medal]}: ${cert.tied ? 'Joint ' : ''}${placing(cert.rank, cert.operators, false).split(' of ')[0]} place`;
    els.push(text(x + 175, y + 128, MEDAL_NAMES[cert.medal].toUpperCase(), 'display', 54, CERT.ink, 'start', 300, { spacing: 2 }));
    els.push(text(x + 175, y + 172, name.split(': ')[1]!, 'body', 32, CERT.inkMuted, 'start', 300));
    fact('Medal', name);
    if (cert.victory) {
      stamp(els, x + w - 165, y + 130, 'VICTORY', 44);
      fact('Stamp', 'VICTORY');
    }
    y += 222;
  }
  const items: { label: string; kind: Achievement | 'together' }[] = cert.achievements.map((a) => ({ label: ACHIEVEMENT_NAMES[a], kind: a }));
  if (cert.fleetDestroyedTogether) items.push({ label: `Fleet destroyed together, ${day(cert.fleetDestroyedTogether.at)}`, kind: 'together' });
  if (items.length) {
    // Badges as chips, two to a row: insignia on the left, label beside it.
    const colW = w / 2;
    const rowH = 82;
    const r = 30;
    items.forEach((it, i) => {
      const bx = x + (i % 2) * colW;
      const cy = y + 36 + Math.floor(i / 2) * rowH;
      insignia(els, bx + r + 4, cy, it.kind, r);
      const lines = wrap(it.label, 'body', 26, colW - 2 * r - 30).slice(0, 2);
      const first = cy + 9 - (lines.length - 1) * 15;
      lines.forEach((line, li) => els.push(text(bx + 2 * r + 22, first + li * 30, line, 'body', 26, CERT.ink, 'start', colW - 2 * r - 26)));
      fact(it.kind === 'together' ? 'Honour' : 'Badge', it.label);
    });
  }
  if (!cert.medal && !items.length) {
    const s = `Served with distinction in ${cert.game.name}`;
    wrap(s, 'bold', 40, w - 60).forEach((line, i) => els.push(text(x + w / 2, LOWER_Y + 170 + i * 52, line, 'bold', 40, CERT.ink, 'middle', w - 40)));
    emblemSmall(els, x + w / 2, LOWER_Y + 330);
    fact('Honours', s);
  }
}

function medal(els: El[], cx: number, cy: number, m: Medal) {
  const metal = CERT[m];
  const rim = CERT[`${m}Rim` as const];
  // Ribbon: a folded V from the top edge down to the clasp.
  const top = cy - 136;
  els.push({ k: 'path', d: `M${cx - 52} ${top}H${cx + 52}L${cx + 26} ${cy - 62}H${cx - 26}Z`, fill: CERT.ribbon });
  els.push({ k: 'path', d: `M${cx - 11} ${top}H${cx + 11}L${cx + 6} ${cy - 62}H${cx - 6}Z`, fill: CERT.ribbonStripe });
  els.push({ k: 'rect', x: cx - 34, y: cy - 74, w: 68, h: 14, fill: rim, rx: 4 });
  // Disc.
  els.push({ k: 'circle', cx, cy, r: 64, fill: metal, stroke: rim, sw: 7 });
  els.push({ k: 'circle', cx, cy, r: 50, stroke: rim, sw: 3 });
  els.push({ k: 'path', d: star(cx, cy, 36, 15), fill: rim });
}

function star(cx: number, cy: number, R: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 ? r : R;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(1)} ${(cy + rad * Math.sin(a)).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}

function stamp(els: El[], cx: number, cy: number, s: string, size = 64) {
  const k = size / 64;
  const w = textWidth(s, 'display', size, 6 * k) + 60 * k;
  const rot = { a: -9, cx, cy };
  els.push({ k: 'rect', x: cx - w / 2, y: cy - 58 * k, w, h: 116 * k, stroke: CERT.stamp, sw: 7 * k, rx: 8, rotate: rot, opacity: 0.92 });
  els.push({ k: 'rect', x: cx - w / 2 + 12 * k, y: cy - 46 * k, w: w - 24 * k, h: 92 * k, stroke: CERT.stamp, sw: 3, rx: 4, rotate: rot, opacity: 0.92 });
  els.push(text(cx, cy + 23 * k, s, 'display', size, CERT.stamp, 'middle', w, { spacing: 6 * k, rotate: -9, opacity: 0.92 }));
}

function insignia(els: El[], cx: number, cy: number, kind: Achievement | 'together', r = 48) {
  const k = r / 48;
  els.push({ k: 'circle', cx, cy, r, fill: CERT.plate, stroke: CERT.accentDeep, sw: 5 * k });
  const chevron = (dy: number) => `M${cx - 26 * k} ${cy + (dy + 10) * k}L${cx} ${cy + (dy - 10) * k}L${cx + 26 * k} ${cy + (dy + 10) * k}`;
  if (kind === 'first_destroyed') els.push({ k: 'path', d: chevron(0), stroke: CERT.accent, sw: 9 * k });
  else if (kind === 'three_destroyed') els.push({ k: 'path', d: `${chevron(-18)}${chevron(0)}${chevron(18)}`, stroke: CERT.accent, sw: 7 * k });
  else if (kind === 'fleet_destroyed') {
    els.push({ k: 'circle', cx, cy, r: 30 * k, stroke: CERT.accent, sw: 6 * k });
    els.push({ k: 'circle', cx, cy, r: 13 * k, fill: CERT.hit });
  } else els.push({ k: 'path', d: star(cx, cy, 30 * k, 12 * k), fill: CERT.accent });
}

function emblemSmall(els: El[], cx: number, cy: number) {
  els.push({ k: 'circle', cx, cy, r: 46, stroke: CERT.accentDeep, sw: 5 });
  els.push({ k: 'path', d: star(cx, cy, 30, 12), fill: CERT.accentDeep });
}

function battleLog(els: El[], fact: (l: string, v: string) => void, cert: CertificateResponse) {
  const { x, w } = COL.log;
  heading(els, x, w, 'BATTLE LOG');
  const d = cert.details;
  let y = LOWER_Y + 62;
  const sub = (s: string) => {
    els.push(text(x, y, s, 'bold', 27, CERT.inkMuted, 'start', w, { spacing: 3 }));
    y += 38;
  };
  const line = (s: string, lx = x, lw = w) => els.push(text(lx, y, s, 'body', 28, CERT.ink, 'start', lw));
  if (!d) {
    const s = 'Battle details are no longer kept for this month; the numbers and honours are from the final standings.';
    wrap(s, 'body', 28, w).forEach((l) => {
      line(l);
      y += 38;
    });
    fact('Battle details', s);
  } else {
    sub('MACHINES DESTROYED');
    if (!d.destroyed.length) {
      line('None this battle');
      y += 38;
    } else {
      const two = d.destroyed.length > 4;
      const rows = two ? Math.ceil(d.destroyed.length / 2) : d.destroyed.length;
      d.destroyed.slice(0, 10).forEach((m, i) => {
        const col = two ? Math.floor(i / rows) : 0;
        const row = two ? i % rows : i;
        const lw = two ? w / 2 - 10 : w;
        els.push(text(x + col * (w / 2), y + row * 36, `${m.name}, ${day(m.at)}`, 'body', 26, CERT.ink, 'start', lw));
      });
      y += Math.min(rows, 5) * 36 + 4;
    }
    fact('Machines destroyed (dates)', d.destroyed.length ? d.destroyed.map((m) => `${m.name} (${day(m.at)})`).join(', ') : 'None');
    sub('BEST SHOT');
    const best = !d.bestShot
      ? 'No hits this battle'
      : `${d.bestShot.machineName ? `Destroyed the ${d.bestShot.machineName}` : 'First hit'}, ${dayTime(d.bestShot.at)}${d.bestShot.square ? ` in ${d.bestShot.square}` : ''}`;
    wrap(best, 'body', 28, w)
      .slice(0, 2)
      .forEach((l) => {
        line(l);
        y += 36;
      });
    fact('Best shot', best);
  }
  y += 6;
  sub('PLAYING OPTIONS');
  const opts = optionLabels(cert.game.rules).join(' · ');
  wrap(opts, 'body', 26, w)
    .slice(0, 3)
    .forEach((l) => {
      els.push(text(x, y, l, 'body', 26, CERT.ink, 'start', w));
      y += 34;
    });
  fact('Playing options', opts);
}

const BOARD_SYMBOL: Record<string, string> = { o: 'miss', x: 'hit', '#': 'destroyed', '-': 'blocked', '.': 'unplayed' };

function board(els: El[], fact: (l: string, v: string) => void, cert: CertificateResponse) {
  const { x, w } = COL.board;
  heading(els, x, w, 'FINAL BOARD');
  const b = cert.details?.board;
  if (!b) {
    const s = cert.details
      ? 'The organiser did not reveal this fleet, so the board is not shown: it would show where machines were.'
      : 'Not available for this battle.';
    wrap(s, 'body', 28, w).forEach((l, i) => els.push(text(x, LOWER_Y + 62 + i * 38, l, 'body', 28, CERT.inkMuted, 'start', w)));
    fact('Final board', s);
    return;
  }
  // Board on the left, key in a column on its right; the pair is centred in the column.
  const keyW = 250;
  const gap = 44;
  const top = LOWER_Y + 56;
  const maxH = 1572 - top;
  const size = Math.min((w - keyW - gap - 16) / b.cols, maxH / b.rows);
  const bw = size * b.cols;
  const bh = size * b.rows;
  const bx = x + (w - (bw + gap + keyW)) / 2 + 8;
  els.push({ k: 'rect', x: bx - 8, y: top - 8, w: bw + 16, h: bh + 16, fill: CERT.sea, rx: 6 });
  const counts: Record<string, number> = {};
  for (let i = 0; i < b.cells.length; i++) {
    const c = b.cells[i]!;
    counts[c] = (counts[c] ?? 0) + 1;
    const cx = bx + (i % b.cols) * size;
    const cy = top + Math.floor(i / b.cols) * size;
    els.push(...boardCell(c, cx, cy, size));
  }
  els.push({ k: 'rect', x: bx, y: top, w: bw, h: bh, stroke: CERT.accent, sw: 3 });
  for (const m of b.unfound) els.push({ k: 'path', d: outline(m.cells, b.cols, bx, top, size), stroke: CERT.accent, sw: 4, dash: '10 7' });
  // Key, stacked beside the board.
  const kx = bx + bw + 8 + gap;
  const sw = 34;
  let ky = top + 4;
  const items: [string, string][] = [
    ['o', 'miss'],
    ['x', 'hit'],
    ['#', 'destroyed'],
  ];
  for (const [c, label] of items) {
    els.push({ k: 'rect', x: kx, y: ky, w: sw, h: sw, fill: CERT.sea, rx: 3 });
    els.push(...boardCell(c, kx, ky, sw));
    els.push(text(kx + sw + 16, ky + 26, label, 'body', 27, CERT.ink, 'start', keyW - sw - 16));
    ky += 54;
  }
  els.push({ k: 'rect', x: kx, y: ky, w: sw, h: sw, fill: CERT.sea, rx: 3 });
  els.push({ k: 'rect', x: kx + 6, y: ky + 6, w: sw - 12, h: sw - 12, stroke: CERT.accent, sw: 3, dash: '6 4' });
  els.push(text(kx + sw + 16, ky + 26, 'not destroyed', 'body', 27, CERT.ink, 'start', keyW - sw - 16));
  ky += 76;
  els.push(text(kx, ky, 'SQUARES', 'bold', 22, CERT.inkMuted, 'start', keyW, { spacing: 4 }));
  els.push(text(kx, ky + 34, `${b.firstSquare} to ${b.lastSquare}`, 'body', 27, CERT.ink, 'start', keyW));
  const notFound = b.unfound.map((u) => u.name);
  fact(
    'Final board',
    `${count(counts.x ?? 0, 'hit square', 'hit squares')}, ${count(counts.o ?? 0, 'miss', 'misses')}, ` +
      `${count(counts['#'] ?? 0, 'square', 'squares')} of destroyed machines` +
      (notFound.length ? `; not destroyed: ${notFound.join(', ')}` : '') +
      ` (${b.firstSquare} to ${b.lastSquare})`,
  );
}

/** "1 miss", "2 misses". */
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function boardCell(c: string, x: number, y: number, s: number): El[] {
  const pad = s * 0.22;
  switch (c) {
    case 'o':
      return [{ k: 'circle', cx: x + s / 2, cy: y + s / 2, r: Math.max(1.5, s * 0.13), fill: CERT.miss }];
    case 'x':
      return [
        {
          k: 'path',
          d: `M${x + pad} ${y + pad}L${x + s - pad} ${y + s - pad}M${x + s - pad} ${y + pad}L${x + pad} ${y + s - pad}`,
          stroke: CERT.hit,
          sw: Math.max(1.5, s * 0.14),
        },
      ];
    case '#':
      return [
        { k: 'rect', x: x + s * 0.08, y: y + s * 0.08, w: s * 0.84, h: s * 0.84, fill: CERT.destroyed },
        {
          k: 'path',
          d: `M${x + pad} ${y + pad}L${x + s - pad} ${y + s - pad}M${x + s - pad} ${y + pad}L${x + pad} ${y + s - pad}`,
          stroke: CERT.sea,
          sw: Math.max(1.5, s * 0.12),
        },
      ];
    case '-':
      return [
        {
          k: 'path',
          d: `M${x} ${y + s}L${x + s} ${y}M${x} ${y + s / 2}L${x + s / 2} ${y}M${x + s / 2} ${y + s}L${x + s} ${y + s / 2}`,
          stroke: CERT.boardLine,
          sw: Math.max(1, s * 0.05),
        },
      ];
    default:
      return [{ k: 'rect', x, y, w: s, h: s, stroke: CERT.boardLine, sw: Math.max(0.5, s * 0.03) }];
  }
}
export const BOARD_SYMBOLS = BOARD_SYMBOL;

/** The outline around a set of cells: every cell edge not shared with another cell of the set. */
function outline(cells: readonly number[], cols: number, x0: number, y0: number, s: number): string {
  const set = new Set(cells);
  let d = '';
  for (const c of cells) {
    const cx = x0 + (c % cols) * s;
    const cy = y0 + Math.floor(c / cols) * s;
    const col = c % cols;
    if (!set.has(c - cols)) d += `M${cx} ${cy}h${s}`;
    if (!set.has(c + cols)) d += `M${cx} ${cy + s}h${s}`;
    if (col === 0 || !set.has(c - 1)) d += `M${cx} ${cy}v${s}`;
    if (col === cols - 1 || !set.has(c + 1)) d += `M${cx + s} ${cy}v${s}`;
  }
  return d;
}

function verification(els: El[], fact: (l: string, v: string) => void, input: LayoutInput) {
  const { cert } = input;
  const x = FOOT.x + 860;
  const w = 1300;
  const link = `${input.origin}${cert.path}`;
  els.push(text(x, FOOT.y + 70, 'VERIFICATION', 'bold', 26, CERT.accent, 'start', w, { spacing: 6 }));
  els.push(text(x, FOOT.y + 128, `Certificate ${cert.number}`, 'bold', 40, CERT.light, 'start', w));
  const finalised = cert.game.finalisedAt ? `Results final: ${day(cert.game.finalisedAt)}` : 'Results final';
  els.push(text(x, FOOT.y + 178, finalised, 'body', 28, CERT.light, 'start', w));
  const check = fleetCheckText(input.fleetCheck);
  els.push(text(x, FOOT.y + 222, check, 'body', 28, CERT.light, 'start', w));
  els.push(text(x, FOOT.y + 276, link, 'body', 28, CERT.accent, 'start', w));
  fact('Certificate number', cert.number);
  fact('Results final', cert.game.finalisedAt ? day(cert.game.finalisedAt) : '-');
  fact('Fleet check', check);
  fact('Link', link);
  // QR code on a paper square with a quiet zone.
  const modules = qrMatrix(link);
  const size = 290;
  const qx = FOOT.x + FOOT.w - size - 30;
  const qy = FOOT.y + (FOOT.h - size) / 2;
  els.push({ k: 'rect', x: qx, y: qy, w: size, h: size, fill: '#ffffff', rx: 6 });
  els.push({ k: 'qr', x: qx, y: qy, size, modules });
}

export function fleetCheckText(c: FleetCheck): string {
  switch (c.state) {
    case 'verified':
      return `Fleet verified against the commitment published ${day(c.committedAt)}`;
    case 'unrevealed':
      return 'Fleet not revealed by the organiser';
    case 'failed':
      return `Fleet check: could not verify - ${c.reason}`;
    default:
      return 'Fleet check in progress';
  }
}
