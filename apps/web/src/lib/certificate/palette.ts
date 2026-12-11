/**
 * Certificate colours (spec 016, research R11). Fixed values, not the site's CSS variables, so a
 * certificate looks the same whichever theme it was viewed in and its downloads never depend on
 * the viewer. Taken from the gunmetal and camo palette in styles.css; contrast.test.ts checks
 * every text pair listed in TEXT_PAIRS.
 */
export const CERT = {
  /** Gunmetal ground of the frame. */
  ground: '#24282d',
  groundDeep: '#1c1f23',
  /** Woodland camouflage patches (as --camo), only in the frame band where no text sits. */
  camo: ['#2c3034', '#40463a', '#555a4b', '#191b1e'] as const,
  /** Engraved rules, rivets and corner brackets. */
  accent: '#bcc47f',
  accentDeep: '#687250',
  /** Dispatch paper of the centre panel and its ink. */
  paper: '#e6dec2',
  paperShade: '#d6cdaa',
  ink: '#1f2023',
  inkMuted: '#4b4a40',
  /** Rubber-stamp red (VICTORY). */
  stamp: '#9b2318',
  /** Gunmetal plates for the stat strip, on the paper. */
  plate: '#2e3339',
  plateLine: '#4a5159',
  light: '#e6e8ea',
  /** Board picture. */
  sea: '#161d22',
  boardLine: '#4a5159',
  hit: '#f2b134',
  destroyed: '#ff6b5b',
  miss: '#a9b0b8',
  /** Podium medals: metal, darker rim, and ribbon. */
  gold: '#d4af37',
  goldRim: '#8a6d1a',
  silver: '#c0c4c8',
  silverRim: '#6f7479',
  bronze: '#b0703c',
  bronzeRim: '#6e4422',
  ribbon: '#3b4a2c',
  ribbonStripe: '#bcc47f',
} as const;

/** Every text colour on the background it is drawn on; `large` text (24 px or more at A4) needs 3:1, the rest 4.5:1. */
export const TEXT_PAIRS: { name: string; text: string; bg: string; large?: boolean }[] = [
  { name: 'header text on the frame', text: CERT.light, bg: CERT.ground },
  { name: 'header accent on the frame', text: CERT.accent, bg: CERT.ground },
  { name: 'footer text on the deep frame', text: CERT.light, bg: CERT.groundDeep },
  { name: 'citation ink on paper', text: CERT.ink, bg: CERT.paper },
  { name: 'muted ink on paper', text: CERT.inkMuted, bg: CERT.paper },
  { name: 'muted ink on shaded paper', text: CERT.inkMuted, bg: CERT.paperShade },
  { name: 'ink on shaded paper', text: CERT.ink, bg: CERT.paperShade },
  { name: 'VICTORY stamp on paper', text: CERT.stamp, bg: CERT.paper, large: true },
  { name: 'stat value on plate', text: CERT.light, bg: CERT.plate },
  { name: 'stat label on plate', text: CERT.accent, bg: CERT.plate },
  { name: 'board caption on sea', text: CERT.light, bg: CERT.sea },
  { name: 'medal text on gold', text: CERT.ink, bg: CERT.gold, large: true },
  { name: 'medal text on silver', text: CERT.ink, bg: CERT.silver, large: true },
  { name: 'medal text on bronze', text: CERT.ink, bg: CERT.bronze, large: true },
];
