/**
 * Certificate records (spec 016, ADR-0026). When a battle is finalised, each ranked player's shot
 * record is reduced to what their certificate needs and kept with the final standings: the squares
 * they hit and missed, the machines they destroyed and when, and their best shot. Pure: no I/O.
 *
 * Privacy: no worked callsign, and no time other than destruction times and the best shot. Which
 * of it may be shown (squares only once the fleet is revealed) is decided when it is read.
 */
import type { FleetMachine } from './fleet.js';
import type { ShotRecord } from './summary.js';

export interface CertificateRecord {
  v: 1;
  /** Squares the player shot that were hits (sorted, unique). */
  h: number[];
  /** Squares the player shot that were never hits (sorted, unique). */
  m: number[];
  /** Machines the player destroyed (or was credited with) as [ordinal, at], oldest first. */
  d: [number, number][];
  /** Best shot [at, ordinal or -1, cell]: the hit that destroyed their first machine, else their first hit. Absent with no hits. */
  b?: [number, number, number];
}

export function certificateRecord(shots: ShotRecord, fleet: readonly FleetMachine[]): CertificateRecord {
  // Runs for every player in the finalise request, so no sets or sorts over the shots: one flag per
  // board square (0 unshot, 1 miss, 2 hit), read back in square order.
  let size = 0;
  for (const x of shots.s) if (x[0] >= size) size = x[0] + 1;
  const flag = new Uint8Array(size);
  for (const x of shots.s)
    if (x[1]) flag[x[0]] = 2;
    else if (flag[x[0]] === 0) flag[x[0]] = 1;
  const h: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < size; i++)
    if (flag[i] === 2) h.push(i);
    else if (flag[i] === 1) m.push(i);
  const d = shots.d.map(([o, at]) => [o, at] as [number, number]);
  if (d.length > 1) d.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const rec: CertificateRecord = { v: 1, h, m, d };
  const b = bestShot(shots, d, fleet);
  if (b) rec.b = b;
  return rec;
}

function bestShot(shots: ShotRecord, d: readonly [number, number][], fleet: readonly FleetMachine[]): [number, number, number] | undefined {
  const first = d[0];
  if (first) {
    const cells = new Set(fleet.find((m) => m.ordinal === first[0])?.cells ?? []);
    let best: [number, number, number] | undefined;
    for (const [cell, h, at] of shots.s) if (h && cells.has(cell) && at <= first[1] && (!best || at >= best[0])) best = [at, first[0], cell];
    if (best) return best;
  }
  let firstHit: [number, number, number] | undefined;
  for (const [cell, h, at] of shots.s) if (h && (!firstHit || at < firstHit[0])) firstHit = [at, -1, cell];
  return firstHit;
}

/** Reads a stored record; anything malformed, or of another version, counts as no record. */
export function parseCertificateRecord(json: string | null | undefined): CertificateRecord | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as Partial<CertificateRecord>;
    if (v.v !== 1 || !Array.isArray(v.h) || !Array.isArray(v.m) || !Array.isArray(v.d)) return null;
    return v as CertificateRecord;
  } catch {
    return null;
  }
}
