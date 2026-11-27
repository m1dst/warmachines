/**
 * npm run simulate -- [options]
 *
 * Inputs (one of):
 *   --input <file|dir>        club CSV export or ADIF file(s) (keep real data in data/private/)
 *   --synthetic               seeded synthetic activity (default when no input is given)
 *     --stations 20 --months 2026-01,2026-02,2026-03
 * Parameters:
 *   --allowances 100,150,200,250
 *   --fleets standard-14,classic-17,light-12,skirmish-10
 *   --regions central-europe-v1,central-europe-east-v1
 *   --placements 1000          seeded fleet placements per configuration
 *   --seed war-machines        master seed (same inputs + seed ⇒ identical outputs)
 *   --no-touch                 also apply the optional no-touch placement rule
 *   --out simulation-output/<name>
 * Outputs: report.json, summary.csv, player-months.csv (pseudonymised), SUMMARY.md
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EligibilityMask, RegionDefinition } from '@war-machines/shared';
import { FLEET_PRESETS, coverageGrid, generateSyntheticQsos, runSimulation, validateRegion, type SimulationConfig } from '@war-machines/game-engine';
import { bool, list, num, parseArgs, str } from './lib/args.js';
import { loadHistorical } from './lib/qso-sources.js';

function loadRegion(id: string): { region: RegionDefinition; mask: EligibilityMask } {
  const region = JSON.parse(readFileSync(join('config', 'regions', `${id}.json`), 'utf8')) as RegionDefinition;
  validateRegion(region);
  const maskFile = join('config', 'masks', `${id}-land50-v1.json`);
  if (!existsSync(maskFile)) throw new Error(`No mask for ${id}; run: npm run mask:generate -- --region ${id}`);
  return { region, mask: JSON.parse(readFileSync(maskFile, 'utf8')) as EligibilityMask };
}

function csv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return '';
  const cols = Object.keys(rows[0]!);
  const esc = (v: unknown) => {
    const s = Array.isArray(v) ? v.join('/') : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n') + '\n';
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

async function main(): Promise<void> {
  const args = parseArgs();
  const seed = str(args, 'seed', 'war-machines')!;
  const placements = num(args, 'placements', 1000);
  const allowances = list(args, 'allowances', ['100', '150', '200', '250']).map(Number);
  const fleets = list(args, 'fleets', Object.keys(FLEET_PRESETS));
  const regions = list(args, 'regions', ['central-europe-v1', 'central-europe-east-v1']);
  const input = str(args, 'input');
  const synthetic = bool(args, 'synthetic') || !input;

  const qsos = synthetic
    ? generateSyntheticQsos({
        seed,
        stations: num(args, 'stations', 20),
        months: list(args, 'months', ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']),
      })
    : loadHistorical(input!);

  const configs: SimulationConfig[] = [];
  for (const regionId of regions) {
    const { region, mask } = loadRegion(regionId);
    for (const fleetPreset of fleets) {
      const fleet = FLEET_PRESETS[fleetPreset];
      if (!fleet) throw new Error(`Unknown fleet preset ${fleetPreset}; known: ${Object.keys(FLEET_PRESETS).join(', ')}`);
      for (const allowance of allowances) {
        configs.push({ name: `${regionId}/${fleetPreset}/${allowance}`, allowance, fleetPreset, fleet, region, mask });
        if (bool(args, 'no-touch'))
          configs.push({ name: `${regionId}/${fleetPreset}/${allowance}/no-touch`, allowance, fleetPreset, fleet, region, mask, noTouch: true });
      }
    }
  }

  console.log(`Simulating ${configs.length} configurations × ${placements} placements over ${qsos.length} QSOs (${synthetic ? 'synthetic' : 'historical'})…`);
  const report = runSimulation({ qsos, configs, placements, seed });
  const outDir = str(args, 'out', join('simulation-output', synthetic ? `synthetic-${seed}` : `historical-${seed}`))!;
  mkdirSync(outDir, { recursive: true });
  const meta = { source: synthetic ? 'synthetic' : 'historical (pseudonymised)', ...report };
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(meta, null, 2) + '\n');

  const summaryRows = report.configs.map((c) => ({
    config: c.name,
    region: c.regionId,
    fleet: c.fleetPreset,
    fleet_cells: c.fleetCells,
    allowance: c.allowance,
    player_months: c.playerMonths,
    shots_mean: c.shots.mean,
    shots_p50: c.shots.p50,
    shots_p90: c.shots.p90,
    on_board_rate: c.onBoardRate,
    capped_rate: c.cappedRate,
    exp_hits: c.perPlayerMonth.expectedHits,
    exp_destroyed: c.perPlayerMonth.expectedDestroyed,
    p_one_destroyed: c.perPlayerMonth.pAtLeastOneDestroyed,
    p_three_destroyed: c.perPlayerMonth.pThreeDestroyed,
    p_fleet_cleared: c.perPlayerMonth.pFleetCleared,
    month_p_any_cleared: c.perMonth.pAnyFleetCleared,
    month_p_any_destroyed: c.perMonth.pAnyMachineDestroyed,
    month_winner_score: c.perMonth.meanWinnerScore,
    month_p_tie_top: c.perMonth.pTieAtTop,
  }));
  writeFileSync(join(outDir, 'summary.csv'), csv(summaryRows));
  writeFileSync(join(outDir, 'player-months.csv'), csv(report.playerMonths as unknown as Record<string, unknown>[]));

  const md: string[] = [
    `# War Machines simulation summary`,
    '',
    `- Source: ${meta.source}; ${report.inputQsos} input QSOs; ${report.players} players (pseudonymised)`,
    `- Seed: \`${seed}\`; ${placements} seeded fleet placements per configuration`,
    `- Reproduce: \`npm run simulate -- ${process.argv.slice(2).join(' ')}\``,
    '',
    '| Configuration | Shots p50 (p90) | On-board | Exp. hits | Exp. destroyed | P(≥1 destroyed) | P(fleet cleared) | Month: P(any cleared) | Month: winner score | Month: tie at top |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...report.configs.map(
      (c) =>
        `| ${c.name} | ${c.shots.p50} (${c.shots.p90}) | ${pct(c.onBoardRate)} | ${c.perPlayerMonth.expectedHits.toFixed(2)} | ${c.perPlayerMonth.expectedDestroyed.toFixed(2)} | ${pct(c.perPlayerMonth.pAtLeastOneDestroyed)} | ${pct(c.perPlayerMonth.pFleetCleared)} | ${pct(c.perMonth.pAnyFleetCleared)} | ${c.perMonth.meanWinnerScore.toFixed(1)} | ${pct(c.perMonth.pTieAtTop)} |`,
    ),
    '',
    '## Locator coverage (share of player-months that shot each square)',
    '',
  ];
  for (const regionId of regions) {
    const first = report.configs.find((c) => c.regionId === regionId && c.allowance === Math.max(...allowances));
    if (!first) continue;
    md.push(`### ${regionId} (allowance ${first.allowance})`, '', '```text', ...coverageGrid(first, loadRegion(regionId).region), '```', '');
    md.push(
      `Legal placements by machine length: ${Object.entries(first.legalPlacementsByLength)
        .map(([k, v]) => `${k}→${v}`)
        .join(', ')}; eligible cells ${first.eligibleCells}.`,
      '',
    );
  }
  writeFileSync(join(outDir, 'SUMMARY.md'), md.join('\n'));
  console.log(md.slice(0, 9 + report.configs.length).join('\n'));
  console.log(`\nWrote ${outDir}/report.json, summary.csv, player-months.csv, SUMMARY.md`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.stack : e);
  process.exit(1);
});
