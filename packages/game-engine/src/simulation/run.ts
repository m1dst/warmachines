/**
 * Reproducible balancing simulations (feature 009). Pure: no I/O, no clock, no Math.random.
 *
 * For each configuration (allowance × fleet × region/mask) every player-month is replayed with
 * the real engine rules. Shots depend only on QSOs, allowance and region, so each player-month's
 * shot sequence is computed once; then `placements` seeded fleets are drawn and every month is
 * scored as a real game (all players share the month's fleet).
 */
import type { EligibilityMask, GameRules, MachineSpec, QsoInput, RegionDefinition } from '@war-machines/shared';
import { monthWindow } from '@war-machines/shared';
import { generateFleet } from '../fleet.js';
import { cellLabel } from '../region.js';
import { prepareQsos } from '../replay.js';
import { DEFAULT_RULES } from '../rules.js';
import { computePlayerResult } from '../scoring.js';

export interface SimulationConfig {
  name: string;
  allowance: number;
  fleetPreset: string;
  fleet: MachineSpec[];
  region: RegionDefinition;
  mask: EligibilityMask;
  noTouch?: boolean;
  hitPoints?: number;
  destroyBonus?: number;
}

export interface SimulationInput {
  qsos: { player: string; input: QsoInput }[];
  configs: SimulationConfig[];
  placements: number;
  seed: string;
}

interface ShotSeq {
  player: string;
  month: string;
  eligible: number;
  consumed: number;
  onBoard: number;
  missing: number;
  outOfBoard: number;
  duplicates: number;
  /** cells in shot order with 1-based consumed index */
  shots: { cell: number; index: number }[];
}

export interface Distribution {
  mean: number;
  p10: number;
  p50: number;
  p90: number;
  max: number;
}

export interface ConfigReport {
  name: string;
  allowance: number;
  fleetPreset: string;
  fleetLengths: number[];
  fleetCells: number;
  regionId: string;
  maskId: string;
  eligibleCells: number;
  noTouch: boolean;
  months: number;
  playerMonths: number;
  shots: Distribution;
  consumed: Distribution;
  onBoardRate: number;
  missingLocatorRate: number;
  cappedRate: number;
  perPlayerMonth: {
    expectedHits: number;
    expectedDestroyed: number;
    expectedScore: number;
    pAtLeastOneDestroyed: number;
    pThreeDestroyed: number;
    pFleetCleared: number;
  };
  perMonth: {
    meanWinnerScore: number;
    meanWinnerDestroyed: number;
    pAnyFleetCleared: number;
    pAnyMachineDestroyed: number;
    pTieAtTop: number;
  };
  legalPlacementsByLength: Record<string, number>;
  coverage: number[];
}

export interface PlayerMonthRow {
  config: string;
  player: string;
  month: string;
  eligible: number;
  consumed: number;
  shots: number;
  onBoard: number;
  expectedHits: number;
  expectedDestroyed: number;
  pFleetCleared: number;
}

export interface SimulationReport {
  seed: string;
  placements: number;
  inputQsos: number;
  players: number;
  configs: ConfigReport[];
  playerMonths: PlayerMonthRow[];
}

function dist(values: number[]): Distribution {
  if (values.length === 0) return { mean: 0, p10: 0, p50: 0, p90: 0, max: 0 };
  const s = [...values].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))]!;
  return { mean: round(s.reduce((a, b) => a + b, 0) / s.length), p10: q(0.1), p50: q(0.5), p90: q(0.9), max: s[s.length - 1]! };
}

function round(x: number, d = 4): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}

/** Stable pseudonyms: players ordered by total QSO count desc, then by original key. */
function pseudonymise(qsos: { player: string }[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const q of qsos) counts.set(q.player, (counts.get(q.player) ?? 0) + 1);
  const order = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return new Map(order.map(([k], i) => [k, `P${String(i + 1).padStart(2, '0')}`]));
}

function buildRules(c: SimulationConfig): GameRules {
  return {
    ...DEFAULT_RULES,
    qsoAllowance: c.allowance,
    fleet: c.fleet,
    region: c.region,
    mask: c.mask,
    placement: { noTouch: c.noTouch ?? false },
    scoring: { hitPoints: c.hitPoints ?? DEFAULT_RULES.scoring.hitPoints, destroyBonus: c.destroyBonus ?? DEFAULT_RULES.scoring.destroyBonus },
  };
}

function countLegal(length: number, rules: GameRules): number {
  const { cols, rows } = rules.region;
  const m = rules.mask.cells;
  let n = 0;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c + length <= cols; c++) if (Array.from({ length }, (_, k) => m[r * cols + c + k]).every((x) => x === '1')) n++;
  if (length > 1)
    for (let c = 0; c < cols; c++)
      for (let r = 0; r + length <= rows; r++) if (Array.from({ length }, (_, k) => m[(r + k) * cols + c]).every((x) => x === '1')) n++;
  return n;
}

export function runSimulation(input: SimulationInput): SimulationReport {
  const names = pseudonymise(input.qsos);
  // Group raw records by player.
  const byPlayer = new Map<string, QsoInput[]>();
  for (const q of input.qsos) {
    const list = byPlayer.get(q.player) ?? [];
    list.push(q.input);
    byPlayer.set(q.player, list);
  }
  // Prepare once per player (normalisation is independent of configuration).
  const prepared = new Map<string, ReturnType<typeof prepareQsos>['accepted']>();
  for (const [player, records] of byPlayer) prepared.set(player, prepareQsos(records, { callsign: player, aliases: [] }).accepted);

  const shotCache = new Map<string, ShotSeq[]>();
  const shotSequences = (rules: GameRules): ShotSeq[] => {
    const key = `${rules.qsoAllowance}|${rules.region.id}|${rules.region.west}|${rules.region.north}|${rules.region.cols}|${rules.region.rows}`;
    const hit = shotCache.get(key);
    if (hit) return hit;
    const seqs: ShotSeq[] = [];
    for (const [player, qsos] of prepared) {
      const months = [...new Set(qsos.map((q) => q.monthId))].sort();
      for (const month of months) {
        const window = monthWindow(month)!;
        const r = computePlayerResult({ qsos, rules, fleet: [], window });
        if (r.eligibleQsos === 0) continue;
        seqs.push({
          player: names.get(player)!,
          month,
          eligible: r.eligibleQsos,
          consumed: r.consumedQsos,
          onBoard: r.onBoardContacts,
          missing: r.missingLocator,
          outOfBoard: r.outOfBoard,
          duplicates: r.duplicateSquareContacts,
          shots: r.shots.map((s) => ({ cell: s.cell, index: s.qsoIndex })),
        });
      }
    }
    seqs.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : a.player < b.player ? -1 : 1));
    shotCache.set(key, seqs);
    return seqs;
  };

  const reports: ConfigReport[] = [];
  const rows: PlayerMonthRow[] = [];
  for (const config of input.configs) {
    const rules = buildRules(config);
    const seqs = shotSequences(rules);
    const cells = rules.region.cols * rules.region.rows;
    const months = [...new Set(seqs.map((s) => s.month))].sort();
    const byMonth = new Map(months.map((m) => [m, seqs.filter((s) => s.month === m)]));

    const hitSum = new Float64Array(seqs.length);
    const destroyedSum = new Float64Array(seqs.length);
    const scoreSum = new Float64Array(seqs.length);
    const oneDestroyed = new Float64Array(seqs.length);
    const threeDestroyed = new Float64Array(seqs.length);
    const cleared = new Float64Array(seqs.length);
    const seqIndex = new Map(seqs.map((s, i) => [s, i]));
    let winnerScoreSum = 0;
    let winnerDestroyedSum = 0;
    let anyClearedCount = 0;
    let anyDestroyedCount = 0;
    let tieCount = 0;
    let monthGames = 0;

    for (let p = 0; p < input.placements; p++) {
      const fleet = generateFleet(`${input.seed}|${config.name}|${p}`, rules);
      const owner = new Int16Array(cells).fill(-1);
      for (const m of fleet) for (const c of m.cells) owner[c] = m.ordinal;
      for (const month of months) {
        let best = -1;
        let bestKey: [number, number, number, number] | null = null;
        let tie = false;
        let any = false;
        let anyDestroyed = false;
        for (const s of byMonth.get(month)!) {
          const remaining = fleet.map((m) => m.length);
          let hits = 0;
          let destroyed = 0;
          let lastIdx = 0;
          for (const shot of s.shots) {
            const o = owner[shot.cell]!;
            if (o < 0) continue;
            hits++;
            lastIdx = shot.index;
            if (--remaining[o]! === 0) destroyed++;
          }
          const score = hits * rules.scoring.hitPoints + destroyed * rules.scoring.destroyBonus;
          const i = seqIndex.get(s)!;
          hitSum[i] = hitSum[i]! + hits;
          destroyedSum[i] = destroyedSum[i]! + destroyed;
          scoreSum[i] = scoreSum[i]! + score;
          if (destroyed >= 1) oneDestroyed[i] = oneDestroyed[i]! + 1;
          if (destroyed >= 3) threeDestroyed[i] = threeDestroyed[i]! + 1;
          if (destroyed === fleet.length) {
            cleared[i] = cleared[i]! + 1;
            any = true;
          }
          if (destroyed > 0) anyDestroyed = true;
          const key: [number, number, number, number] = [score, destroyed, hits, score > 0 ? -lastIdx : -Infinity];
          if (bestKey === null || compareKeys(key, bestKey) > 0) {
            bestKey = key;
            best = score;
            tie = false;
          } else if (compareKeys(key, bestKey) === 0) tie = true;
        }
        monthGames++;
        winnerScoreSum += Math.max(0, best);
        winnerDestroyedSum += bestKey ? bestKey[1] : 0;
        if (any) anyClearedCount++;
        if (anyDestroyed) anyDestroyedCount++;
        if (tie) tieCount++;
      }
    }

    const n = input.placements;
    const coverage = new Array<number>(cells).fill(0);
    for (const s of seqs) for (const shot of s.shots) coverage[shot.cell]!++;
    const pm = Math.max(1, seqs.length);
    const legal: Record<string, number> = {};
    for (const len of [...new Set(config.fleet.map((m) => m.length))].sort((a, b) => a - b)) legal[String(len)] = countLegal(len, rules);
    const totalConsumed = seqs.reduce((a, s) => a + s.consumed, 0) || 1;

    reports.push({
      name: config.name,
      allowance: config.allowance,
      fleetPreset: config.fleetPreset,
      fleetLengths: config.fleet.map((m) => m.length),
      fleetCells: config.fleet.reduce((a, m) => a + m.length, 0),
      regionId: config.region.id,
      maskId: config.mask.id,
      eligibleCells: [...config.mask.cells].filter((c) => c === '1').length,
      noTouch: config.noTouch ?? false,
      months: months.length,
      playerMonths: seqs.length,
      shots: dist(seqs.map((s) => s.shots.length)),
      consumed: dist(seqs.map((s) => s.consumed)),
      onBoardRate: round(seqs.reduce((a, s) => a + s.onBoard, 0) / totalConsumed),
      missingLocatorRate: round(seqs.reduce((a, s) => a + s.missing, 0) / totalConsumed),
      cappedRate: round(seqs.filter((s) => s.eligible >= config.allowance).length / pm),
      perPlayerMonth: {
        expectedHits: round(sum(hitSum) / (pm * n)),
        expectedDestroyed: round(sum(destroyedSum) / (pm * n)),
        expectedScore: round(sum(scoreSum) / (pm * n)),
        pAtLeastOneDestroyed: round(sum(oneDestroyed) / (pm * n)),
        pThreeDestroyed: round(sum(threeDestroyed) / (pm * n)),
        pFleetCleared: round(sum(cleared) / (pm * n)),
      },
      perMonth: {
        meanWinnerScore: round(winnerScoreSum / Math.max(1, monthGames)),
        meanWinnerDestroyed: round(winnerDestroyedSum / Math.max(1, monthGames)),
        pAnyFleetCleared: round(anyClearedCount / Math.max(1, monthGames)),
        pAnyMachineDestroyed: round(anyDestroyedCount / Math.max(1, monthGames)),
        pTieAtTop: round(tieCount / Math.max(1, monthGames)),
      },
      legalPlacementsByLength: legal,
      coverage: coverage.map((c) => round(c / pm)),
    });
    seqs.forEach((s, i) =>
      rows.push({
        config: config.name,
        player: s.player,
        month: s.month,
        eligible: s.eligible,
        consumed: s.consumed,
        shots: s.shots.length,
        onBoard: s.onBoard,
        expectedHits: round(hitSum[i]! / n),
        expectedDestroyed: round(destroyedSum[i]! / n),
        pFleetCleared: round(cleared[i]! / n),
      }),
    );
  }

  return { seed: input.seed, placements: input.placements, inputQsos: input.qsos.length, players: names.size, configs: reports, playerMonths: rows };
}

function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! > b[i]! ? 1 : -1;
  return 0;
}

function sum(a: Float64Array): number {
  let s = 0;
  for (const x of a) s += x;
  return s;
}

/** CSV/Markdown helpers for reports. */
export function coverageGrid(report: ConfigReport, region: RegionDefinition): string[] {
  const lines: string[] = [];
  for (let r = 0; r < region.rows; r++) {
    lines.push(
      Array.from({ length: region.cols }, (_, c) => {
        const i = r * region.cols + c;
        return `${cellLabel(i, region)}:${Math.round(report.coverage[i]! * 100)}%`.padEnd(9);
      }).join(' '),
    );
  }
  return lines;
}
