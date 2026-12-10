/**
 * npm run bench:summary (spec 014, ADR-0023): times the CPU work the finalise step adds for the
 * month in numbers, on synthetic months of 25, 50, 100 and 250 players with 250 counting contacts
 * each: parsing every player's stored shot record, `summariseMonth`, building every player's
 * certificate record (spec 016), and serialising the results.
 * The Worker runs the same V8 engine; the Free plan allows 10 ms CPU per invocation. D1 reads and
 * writes are I/O and do not count towards CPU time.
 * Exit: 0 when 250 players stay under the budget below, 1 otherwise.
 */
import {
  DEFAULT_RULES,
  certificateRecord,
  generateFleet,
  parseShotRecord,
  shotRecord,
  summariseMonth,
  type CertificateRecord,
  type FleetMachine,
  type PlayerResult,
} from '@war-machines/game-engine';
import { isMain } from './lib/cli.js';

/** Well inside the 10 ms limit, leaving room for the rest of the finalising request. */
export const BUDGET_MS = 4;
const SIZES = [25, 50, 100, 250];
const CONTACTS = 250;

/** A seeded pseudo-random generator so every run measures the same month. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Synthetic stored rows: up to CONTACTS shots each, on distinct squares, some hits and destroys. */
export function syntheticRows(players: number, fleet: readonly FleetMachine[]): { player_id: number; score: number; shots_json: string }[] {
  const cells = DEFAULT_RULES.region.cols * DEFAULT_RULES.region.rows;
  const machineAt = new Map<number, number>();
  for (const m of fleet) for (const c of m.cells) machineAt.set(c, m.ordinal);
  const rand = rng(players);
  const start = 1_793_491_200; // 2026-11-01
  return Array.from({ length: players }, (_, p) => {
    const shots: PlayerResult['shots'] = [];
    const seen = new Set<number>();
    for (let i = 0; i < CONTACTS && seen.size < cells; i++) {
      const cell = Math.floor(rand() * cells);
      if (seen.has(cell)) continue;
      seen.add(cell);
      const ordinal = machineAt.get(cell) ?? null;
      shots.push({
        cell,
        qsoIndex: i + 1,
        qsoAt: start + i * 600 + p,
        workedCallsign: 'X',
        hit: ordinal !== null,
        machineOrdinal: ordinal,
        hits: ordinal === null ? 0 : 1,
      });
    }
    const destroyed = fleet
      .filter((m) => m.cells.every((c) => seen.has(c)))
      .map((m, i) => ({ ordinal: m.ordinal, qsoIndex: i + 1, at: start + 86_400 * (i + 1) }));
    return { player_id: p + 1, score: shots.filter((s) => s.hit).length + destroyed.length * 5, shots_json: JSON.stringify(shotRecord({ shots, destroyed })) };
  });
}

/** Median time, in ms, of the finalise step's summary work for `players` players. */
export function measure(players: number, runs = 25): number {
  const fleet = generateFleet('bench-summary-seed', DEFAULT_RULES);
  const rows = syntheticRows(players, fleet);
  const times: number[] = [];
  for (let i = 0; i < runs + 3; i++) {
    const t0 = performance.now();
    const summaryRows = rows.map((r) => ({ playerId: r.player_id, score: r.score, shots: parseShotRecord(r.shots_json) }));
    const s = summariseMonth(summaryRows, fleet, DEFAULT_RULES, true);
    JSON.stringify(s);
    // Spec 016: every player's certificate record, serialised into the one finalise statement.
    const certs: Record<string, CertificateRecord> = {};
    for (const r of summaryRows) if (r.shots) certs[String(r.playerId)] = certificateRecord(r.shots, fleet);
    JSON.stringify(certs);
    const t = performance.now() - t0;
    if (i >= 3) times.push(t); // the first runs warm up the engine
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)]!;
}

export function main(): number {
  const results = SIZES.map((n) => ({ players: n, ms: measure(n) }));
  console.log(
    `Month in numbers and certificate records at finalisation: summariseMonth and certificateRecord over stored shot records (${CONTACTS} contacts per player), median of 25 runs`,
  );
  for (const r of results) console.log(`  ${String(r.players).padStart(3)} players  ${r.ms.toFixed(2)} ms`);
  const worst = results[results.length - 1]!;
  const ok = worst.ms < BUDGET_MS;
  console.log(
    ok
      ? `✔ ${worst.players} players stay under ${BUDGET_MS} ms (limit 10 ms CPU).`
      : `✖ ${worst.players} players take ${worst.ms.toFixed(2)} ms: over the ${BUDGET_MS} ms budget.`,
  );
  return ok ? 0 : 1;
}

if (isMain(import.meta.url)) process.exit(main());
