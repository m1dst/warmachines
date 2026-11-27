/**
 * npm run geo:build -- [--region central-europe-v1] [--margin 1.5]
 *
 * Builds the bundled geographic layer for the board (ADR-0010): Natural Earth 1:50m country
 * polygons and 1:10m major lakes (public domain), clipped to the region plus a margin, thinned
 * and quantised to 0.01°, emitted as SVG path data in plate carrée (x = lon, y = −lat).
 * Output: apps/web/src/geo/<regionId>.json
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RegionDefinition } from '@war-machines/shared';
import { regionBounds, validateRegion } from '@war-machines/game-engine';
import { num, parseArgs, str } from './lib/args.js';
import { clipPolygons, loadNaturalEarth, thinRing, type Polygon } from './lib/geo.js';

function toPath(polygons: Polygon[]): string {
  const parts: string[] = [];
  for (const poly of polygons)
    for (const ring of poly) {
      const thin = thinRing(ring, 0.02);
      if (thin.length < 3) continue;
      parts.push('M' + thin.map(([x, y]) => `${x.toFixed(2)} ${(-y).toFixed(2)}`).join('L') + 'Z');
    }
  return parts.join('');
}

async function main(): Promise<void> {
  const args = parseArgs();
  const regionId = str(args, 'region', 'central-europe-v1')!;
  const margin = num(args, 'margin', 1.5);
  const region = JSON.parse(readFileSync(join('config', 'regions', `${regionId}.json`), 'utf8')) as RegionDefinition;
  validateRegion(region);
  const b = regionBounds(region);
  const box = { west: b.west - margin, east: b.east + margin, south: b.south - margin / 2, north: b.north + margin / 2 };

  const countries = (await loadNaturalEarth('ne_50m_admin_0_countries'))
    .map((f) => {
      const polygons = clipPolygons(f.polygons, box);
      const lx = Number(f.properties.LABEL_X);
      const ly = Number(f.properties.LABEL_Y);
      const labelInside = lx > b.west && lx < b.east && ly > b.south && ly < b.north;
      return {
        id: String(f.properties.ADM0_A3 ?? f.properties.ISO_A3 ?? ''),
        name: String(f.properties.NAME ?? f.properties.ADMIN ?? ''),
        path: toPath(polygons),
        ...(labelInside ? { label: [Number(lx.toFixed(2)), Number((-ly).toFixed(2))] } : {}),
      };
    })
    .filter((c) => c.path.length > 0)
    .sort((a, c) => a.id.localeCompare(c.id));

  const lakes = (await loadNaturalEarth('ne_10m_lakes'))
    .filter((f) => Number(f.properties.scalerank ?? 99) <= 8)
    .map((f) => toPath(clipPolygons(f.polygons, box)))
    .filter((p) => p.length > 0);

  const out = {
    regionId,
    source: 'Natural Earth (public domain): ne_50m_admin_0_countries, ne_10m_lakes',
    projection: 'equirectangular (plate carrée); x = longitude, y = −latitude',
    bbox: box,
    countries,
    lakes,
  };
  mkdirSync(join('apps', 'web', 'src', 'geo'), { recursive: true });
  const file = join('apps', 'web', 'src', 'geo', `${regionId}.json`);
  writeFileSync(file, JSON.stringify(out));
  console.log(`Wrote ${file}: ${countries.length} countries, ${lakes.length} lakes, ${(JSON.stringify(out).length / 1024).toFixed(0)} KiB`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
