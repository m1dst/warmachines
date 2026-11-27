/**
 * Minimal planar geometry for GeoJSON in lon/lat (plate carrée): rectangle clipping,
 * point-in-polygon and Natural Earth loading. No dependencies (ADR-0009).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export type Ring = [number, number][];
export type Polygon = Ring[]; // outer ring + holes
export interface BBox {
  west: number;
  east: number;
  south: number;
  north: number;
}

export interface GeoFeature {
  properties: Record<string, unknown>;
  polygons: Polygon[];
}

const NE_BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
export const NE_DIR = join(process.cwd(), 'data', 'natural-earth');

/** Loads a Natural Earth GeoJSON dataset, downloading it (public domain) if missing. */
export async function loadNaturalEarth(name: string): Promise<GeoFeature[]> {
  const file = join(NE_DIR, `${name}.geojson`);
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    console.log(`Downloading ${name} from Natural Earth…`);
    const res = await fetch(`${NE_BASE}${name}.geojson`);
    if (!res.ok) throw new Error(`Download failed (${res.status}) for ${name}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  const json = JSON.parse(readFileSync(file, 'utf8')) as {
    features: { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } | null }[];
  };
  return json.features
    .filter((f) => f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'))
    .map((f) => ({
      properties: f.properties,
      polygons: (f.geometry!.type === 'Polygon' ? [f.geometry!.coordinates] : f.geometry!.coordinates) as Polygon[],
    }));
}

export function ringBBox(ring: Ring): BBox {
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const [x, y] of ring) {
    if (x < west) west = x;
    if (x > east) east = x;
    if (y < south) south = y;
    if (y > north) north = y;
  }
  return { west, east, south, north };
}

export function bboxIntersects(a: BBox, b: BBox): boolean {
  return a.west < b.east && a.east > b.west && a.south < b.north && a.north > b.south;
}

/** Sutherland–Hodgman clip of a ring against an axis-aligned rectangle. */
export function clipRing(ring: Ring, box: BBox): Ring {
  const edges: [(p: [number, number]) => boolean, (a: [number, number], b: [number, number]) => [number, number]][] = [
    [(p) => p[0] >= box.west, (a, b) => intersectX(a, b, box.west)],
    [(p) => p[0] <= box.east, (a, b) => intersectX(a, b, box.east)],
    [(p) => p[1] >= box.south, (a, b) => intersectY(a, b, box.south)],
    [(p) => p[1] <= box.north, (a, b) => intersectY(a, b, box.north)],
  ];
  let output: Ring = ring;
  for (const [inside, intersect] of edges) {
    const input = output;
    output = [];
    if (input.length === 0) break;
    let prev = input[input.length - 1]!;
    for (const cur of input) {
      if (inside(cur)) {
        if (!inside(prev)) output.push(intersect(prev, cur));
        output.push(cur);
      } else if (inside(prev)) {
        output.push(intersect(prev, cur));
      }
      prev = cur;
    }
  }
  return output;
}

function intersectX(a: [number, number], b: [number, number], x: number): [number, number] {
  const t = (x - a[0]) / (b[0] - a[0]);
  return [x, a[1] + t * (b[1] - a[1])];
}
function intersectY(a: [number, number], b: [number, number], y: number): [number, number] {
  const t = (y - a[1]) / (b[1] - a[1]);
  return [a[0] + t * (b[0] - a[0]), y];
}

/** Clips every polygon's rings to the box, dropping empty results. */
export function clipPolygons(polygons: Polygon[], box: BBox): Polygon[] {
  const out: Polygon[] = [];
  for (const poly of polygons) {
    if (!poly[0] || !bboxIntersects(ringBBox(poly[0]), box)) continue;
    const rings = poly.map((r) => clipRing(r, box)).filter((r) => r.length >= 3);
    if (rings.length && poly[0] && clipRing(poly[0], box).length >= 3) out.push(rings);
  }
  return out;
}

/** Even–odd point-in-polygon across all rings (holes handled naturally). */
export function pointInRings(x: number, y: number, rings: Ring[]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!;
      const [xj, yj] = ring[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Fraction of a box covered by `land` minus `water`, by regular grid sampling. */
export function coverageFraction(box: BBox, land: Ring[], water: Ring[], samples = 40): number {
  if (land.length === 0) return 0;
  let hits = 0;
  const dx = (box.east - box.west) / samples;
  const dy = (box.north - box.south) / samples;
  for (let i = 0; i < samples; i++)
    for (let j = 0; j < samples; j++) {
      const x = box.west + (i + 0.5) * dx;
      const y = box.south + (j + 0.5) * dy;
      if (pointInRings(x, y, land) && !pointInRings(x, y, water)) hits++;
    }
  return hits / (samples * samples);
}

/** Drops consecutive points closer than `tolerance` degrees (cheap simplification). */
export function thinRing(ring: Ring, tolerance: number): Ring {
  const out: Ring = [];
  for (const p of ring) {
    const last = out[out.length - 1];
    if (!last || Math.abs(p[0] - last[0]) >= tolerance || Math.abs(p[1] - last[1]) >= tolerance) out.push(p);
  }
  return out;
}
