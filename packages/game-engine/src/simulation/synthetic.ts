/**
 * Seeded synthetic FT8 activity generator for simulations and fixtures (no real data).
 * Model: each synthetic station logs a monthly number of FT8 QSOs drawn from a skewed
 * distribution; each QSO is European (weighted towards activity centres), DX (off-board) or
 * missing a locator. Parameters are calibrated loosely against aggregate club statistics
 * (≈190 FT8 QSOs per player-month, ≈22% without locator) and are documented, not authoritative.
 */
import type { QsoInput } from '@war-machines/shared';
import { Prng } from '@sdarc/radio-kit/random';

export interface SyntheticOptions {
  seed: string;
  stations: number;
  months: string[]; // "YYYY-MM"
  meanQsosPerMonth?: number;
  missingLocatorRate?: number;
  dxRate?: number;
  /** Probability a station is inactive in a given month. */
  inactiveRate?: number;
}

export interface SyntheticQso {
  player: string;
  input: QsoInput;
}

/** Activity centres (lon, lat, weight, spread°). Synthetic, not measured. */
const CENTRES: [number, number, number, number][] = [
  [10, 51, 10, 3.5], // Germany
  [19, 52, 4, 3], // Poland
  [12.5, 43.5, 5, 3], // Italy
  [2.5, 47, 4, 3], // France
  [5, 52, 3, 1.5], // Benelux
  [15, 50, 3, 2], // Czechia
  [-3.5, 40, 4, 3], // Iberia
  [-1.5, 53, 4, 2], // UK
  [25, 60, 2, 4], // Nordics
  [30, 50, 3, 4], // Ukraine
  [37, 55, 3, 4], // Russia W
  [20, 47, 2, 2], // Hungary
  [17, 44, 1.5, 2], // Balkans
];

const BANDS = ['20m', '20m', '20m', '40m', '40m', '15m', '17m', '10m', '30m', '80m', '6m'];

function gaussian(p: Prng): number {
  // Box–Muller with deterministic uniforms in (0,1).
  const u = (p.nextUint32() + 1) / 4294967297;
  const v = (p.nextUint32() + 1) / 4294967297;
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function locatorAt(lon: number, lat: number, p: Prng): string | null {
  const x = lon + 180;
  const y = lat + 90;
  if (x < 0 || x >= 360 || y < 0 || y >= 180) return null;
  const sq =
    String.fromCharCode(65 + Math.floor(x / 20)) + String.fromCharCode(65 + Math.floor(y / 10)) + String(Math.floor((x % 20) / 2)) + String(Math.floor(y % 10));
  // Half of loggers record 6-character locators.
  if (p.nextInt(2) === 0) return sq;
  const sub = String.fromCharCode(65 + Math.floor(((x % 2) / 2) * 24)) + String.fromCharCode(65 + Math.floor((y % 1) * 24));
  return sq + sub;
}

function pickCentre(p: Prng): [number, number, number, number] {
  const total = CENTRES.reduce((a, c) => a + c[2], 0);
  let r = (p.nextUint32() / 4294967296) * total;
  for (const c of CENTRES) {
    r -= c[2];
    if (r <= 0) return c;
  }
  return CENTRES[0]!;
}

export function generateSyntheticQsos(o: SyntheticOptions): SyntheticQso[] {
  const p = new Prng(`synthetic|${o.seed}`);
  const mean = o.meanQsosPerMonth ?? 190;
  const missing = o.missingLocatorRate ?? 0.22;
  const dx = o.dxRate ?? 0.3;
  const inactive = o.inactiveRate ?? 0.25;
  const out: SyntheticQso[] = [];
  for (let s = 0; s < o.stations; s++) {
    const callsign = `M${s % 10}S${String.fromCharCode(65 + (s % 26))}${String.fromCharCode(65 + (Math.floor(s / 26) % 26))}`;
    const activity = Math.exp(gaussian(p) * 0.9); // per-station multiplier (log-normal)
    for (const month of o.months) {
      if (p.nextUint32() / 4294967296 < inactive) continue;
      const n = Math.max(1, Math.round(mean * activity * Math.exp(gaussian(p) * 0.5) * 0.7));
      const [year, mon] = month.split('-').map(Number) as [number, number];
      const days = new Date(Date.UTC(year, mon, 0)).getUTCDate();
      for (let k = 0; k < n; k++) {
        const day = 1 + p.nextInt(days);
        const secs = p.nextInt(86400);
        const date = `${year}${String(mon).padStart(2, '0')}${String(day).padStart(2, '0')}`;
        const time = `${String(Math.floor(secs / 3600)).padStart(2, '0')}${String(Math.floor((secs % 3600) / 60)).padStart(2, '0')}${String(secs % 60).padStart(2, '0')}`;
        let grid: string | undefined;
        const r = p.nextUint32() / 4294967296;
        if (r < missing) grid = undefined;
        else if (r < missing + dx) {
          // DX: anywhere outside Europe.
          const lon = -170 + p.nextInt(340);
          const lat = -50 + p.nextInt(120);
          grid = lon > -15 && lon < 45 && lat > 34 && lat < 70 ? 'FN20' : (locatorAt(lon, lat, p) ?? undefined);
        } else {
          const c = pickCentre(p);
          grid = locatorAt(c[0] + gaussian(p) * c[3], c[1] + gaussian(p) * c[3] * 0.6, p) ?? undefined;
        }
        out.push({
          player: callsign,
          input: {
            call: `DX${p.nextInt(10)}${String.fromCharCode(65 + p.nextInt(26))}${String.fromCharCode(65 + p.nextInt(26))}${String.fromCharCode(65 + p.nextInt(26))}`,
            date,
            time,
            mode: 'FT8',
            band: BANDS[p.nextInt(BANDS.length)]!,
            ...(grid ? { grid } : {}),
          },
        });
      }
    }
  }
  return out;
}
