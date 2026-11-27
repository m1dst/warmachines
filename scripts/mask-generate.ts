/**
 * npm run mask:generate -- [--region central-europe-v1] [--threshold 0.5] [--samples 40]
 *                          [--activity data/private/Qso.csv] [--version 1]
 *
 * Generates a versioned eligibility mask (ADR-0007) from Natural Earth 1:10m land minus
 * lakes, records historical FT8 activity as review evidence only, applies manual overrides
 * from config/masks/<region>.overrides.json, checks that the default fleet fits, and writes:
 *   config/masks/<maskId>.json            — the mask
 *   config/masks/<maskId>.review.md       — human review report (no callsigns)
 *   packages/game-engine/src/defaults/…   — when the region is the engine default
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EligibilityMask, RegionDefinition } from '@war-machines/shared';
import { normalizeQso } from '@war-machines/shared';
import {
  CENTRAL_EUROPE_REGION,
  DEFAULT_RULES,
  FLEET_PRESETS,
  cellBounds,
  cellIndex,
  cellLabel,
  cellSquare,
  columnLabel,
  generateFleet,
  locatorToCell,
  regionBounds,
  validateRegion,
} from '@war-machines/game-engine';
import { num, parseArgs, str } from './lib/args.js';
import { clipPolygons, coverageFraction, loadNaturalEarth, type Ring } from './lib/geo.js';
import { loadHistorical } from './lib/qso-sources.js';

interface Override {
  eligible: boolean;
  reason: string;
}

async function main(): Promise<void> {
  const args = parseArgs();
  const regionId = str(args, 'region', CENTRAL_EUROPE_REGION.id)!;
  const threshold = num(args, 'threshold', 0.5);
  const samples = num(args, 'samples', 40);
  const version = num(args, 'version', 1);
  const activityPath = str(args, 'activity', existsSync('data/private/Qso.csv') ? 'data/private/Qso.csv' : undefined);

  const region = JSON.parse(readFileSync(join('config', 'regions', `${regionId}.json`), 'utf8')) as RegionDefinition;
  validateRegion(region);
  const bounds = regionBounds(region);
  const margin = { west: bounds.west - 0.5, east: bounds.east + 0.5, south: bounds.south - 0.5, north: bounds.north + 0.5 };

  const land = (await loadNaturalEarth('ne_10m_land')).flatMap((f) => clipPolygons(f.polygons, margin));
  const lakes = (await loadNaturalEarth('ne_10m_lakes')).flatMap((f) => clipPolygons(f.polygons, margin));
  const total = region.cols * region.rows;

  // Activity evidence (distinct stations and FT8 QSOs per square). Never decisive on its own.
  const stations: Set<string>[] = Array.from({ length: total }, () => new Set());
  const qsoCounts = new Array<number>(total).fill(0);
  let activityNote = 'none supplied';
  if (activityPath && existsSync(activityPath)) {
    const rows = loadHistorical(activityPath);
    let used = 0;
    for (const r of rows) {
      const n = normalizeQso(r.input);
      // normalizeQso accepts every mode since 2026-11-27; this evidence has always been FT8 only.
      if (!n.ok || n.qso.mode !== 'FT8' || !n.qso.locator) continue;
      const cell = locatorToCell(n.qso.locator, region);
      if (!cell) continue;
      const i = cellIndex(cell, region);
      stations[i]!.add(r.player);
      qsoCounts[i]!++;
      used++;
    }
    const players = new Set(rows.map((r) => r.player)).size;
    activityNote = `${used} on-board FT8 QSOs from ${players} stations (authorised club data; aggregated, no callsigns)`;
  }

  const overridesFile = join('config', 'masks', `${regionId}.overrides.json`);
  const overrides: Record<string, Override> = existsSync(overridesFile)
    ? ((JSON.parse(readFileSync(overridesFile, 'utf8')) as { overrides: Record<string, Override> }).overrides ?? {})
    : {};

  const cells: string[] = [];
  const notes: Record<string, string> = {};
  const fractions: number[] = [];
  for (let i = 0; i < total; i++) {
    const box = cellBounds(i, region);
    const cellLand: Ring[] = land.flatMap((p) => clipPolygons([p], box)).flat();
    const cellWater: Ring[] = lakes.flatMap((p) => clipPolygons([p], box)).flat();
    const fraction = coverageFraction(box, cellLand, cellWater, samples);
    fractions.push(fraction);
    const label = cellLabel(i, region);
    let eligible = fraction >= threshold;
    const evidence = `${stations[i]!.size} stations / ${qsoCounts[i]} FT8 QSOs`;
    let note = `${cellSquare(i, region)}: land ${(fraction * 100).toFixed(0)}% → ${eligible ? 'eligible' : 'blocked'} (threshold ${threshold * 100}%); activity ${evidence}`;
    const o = overrides[label];
    if (o) {
      if (!o.reason) throw new Error(`Override for ${label} needs a reason`);
      eligible = o.eligible;
      note += `; OVERRIDE → ${eligible ? 'eligible' : 'blocked'}: ${o.reason}`;
    }
    cells.push(eligible ? '1' : '0');
    notes[label] = note;
  }

  const mask: EligibilityMask = {
    id: `${regionId}-land${Math.round(threshold * 100)}-v${version}`,
    regionId,
    version,
    cells: cells.join(''),
    method: `Natural Earth 1:10m land minus lakes; ${samples}x${samples} samples per cell; eligible if land >= ${threshold * 100}%; overrides: ${Object.keys(overrides).length}; activity evidence: ${activityNote}`,
    generatedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    notes,
  };

  // Feasibility: every preset must be placeable.
  const feasibility: string[] = [];
  for (const [name, fleet] of Object.entries(FLEET_PRESETS)) {
    try {
      generateFleet('feasibility-check', { ...DEFAULT_RULES, region, mask, fleet });
      feasibility.push(`- ${name}: OK`);
    } catch (e) {
      feasibility.push(`- ${name}: **IMPOSSIBLE** — ${(e as Error).message}`);
    }
  }

  const out = join('config', 'masks', `${mask.id}.json`);
  writeFileSync(out, JSON.stringify(mask, null, 2) + '\n');
  if (regionId === CENTRAL_EUROPE_REGION.id) {
    writeFileSync(join('packages', 'game-engine', 'src', 'defaults', `${regionId}.mask.json`), JSON.stringify(mask, null, 2) + '\n');
  }

  const header = '     ' + Array.from({ length: region.cols }, (_, c) => columnLabel(c).padEnd(5)).join('');
  const grid = Array.from({ length: region.rows }, (_, r) => {
    const row = Array.from({ length: region.cols }, (_, c) => {
      const i = r * region.cols + c;
      return (cells[i] === '1' ? '■' : '·') + String(Math.round(fractions[i]! * 100)).padStart(3) + ' ';
    }).join('');
    return String(r + 1).padStart(3) + '  ' + row;
  });
  const eligibleCount = cells.filter((c) => c === '1').length;
  const review = [
    `# Eligibility mask review: \`${mask.id}\``,
    '',
    `- Region: ${region.name} (\`${region.id}\`), ${region.cols}×${region.rows}`,
    `- Generated: ${mask.generatedAt}`,
    `- Method: ${mask.method}`,
    `- Eligible cells: **${eligibleCount} / ${total}**`,
    '',
    '## Map (■ eligible, · blocked; number = land %)',
    '',
    '```text',
    header,
    ...grid,
    '```',
    '',
    '## Fleet feasibility',
    '',
    ...feasibility,
    '',
    '## Review process',
    '',
    '1. Check each blocked/eligible decision below against an atlas; sea-majority squares stay blocked.',
    '2. Activity counts are evidence only — a square worked by a single station is not made eligible.',
    `3. To change a decision add \`{"<label>": {"eligible": true|false, "reason": "…"}}\` to \`config/masks/${regionId}.overrides.json\`, bump \`--version\`, re-run, and commit both files.`,
    '4. New masks only affect games created afterwards (rules snapshots are immutable).',
    '',
    '## Per-cell notes',
    '',
    '| Cell | Decision and evidence |',
    '|---|---|',
    ...Object.entries(notes).map(([k, v]) => `| ${k} | ${v} |`),
    '',
  ].join('\n');
  writeFileSync(join('config', 'masks', `${mask.id}.review.md`), review);
  console.log(review.split('## Per-cell notes')[0]);
  console.log(`Wrote ${out}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
