# Contract: Fleet Placement, Commitment and Mask Tooling

## Engine modules (`@wm/game-engine`, pure, synchronous)

```ts
import type { Fleet, PlacedMachine, CellLabel } from '@wm/shared';
import type { RulesSnapshot, RegionDefinition, EligibilityMask } from '@wm/game-engine';

// prng.ts
export function cyrb128(input: string): [number, number, number, number];
export interface Prng { nextUint32(): number; nextInt(n: number): number; shuffle<T>(items: T[]): T[] }
export function createPrng(seedString: string): Prng;            // xoshiro128**

// fleet.ts
export interface Candidate { cells: CellLabel[]; orientation: 'H' | 'V' }
export function enumerateCandidates(region: RegionDefinition, mask: EligibilityMask, length: number,
  occupied: ReadonlySet<CellLabel>, noTouch: boolean): Candidate[];   // canonical order
export class FleetPlacementError extends Error {
  readonly code: 'FLEET_PLACEMENT_IMPOSSIBLE';
  readonly deployableCells: number; readonly totalLength: number;
  readonly failedMachine: { type: string; length: number };
}
/** Deterministic in (seed, rulesHash(rules), rules.mask.id). Throws FleetPlacementError. */
export function generateFleet(rules: RulesSnapshot, seed: string): Fleet;
export function isLegalFleet(rules: RulesSnapshot, fleet: Fleet): { ok: true } | { ok: false; issues: string[] };
export function checkFleetFeasible(rules: RulesSnapshot): { ok: true } | { ok: false; error: FleetPlacementError };

// fleet-commitment.ts
export function canonicalLayout(fleet: Fleet): string;
export function fleetCommitment(seed: string, fleet: Fleet): string;          // sha256Hex(seed + canonicalLayout)
export function verifyFleetCommitment(seed: string, fleet: Fleet, commitment: string): boolean;

// fleet-lifecycle.ts
export function canRegenerateFleet(input: { now: string; startsAt: string; attributedQsoCount: number }):
  { ok: true } | { ok: false; code: 'FLEET_LOCKED'; reason: 'STARTED' | 'HAS_QSOS' };

// fleet-public.ts
export type GameState = 'scheduled' | 'active' | 'closed' | 'completed';
export type PublicFleetView =
  | { revealed: false; commitment: string }
  | { revealed: true; commitment: string; seed: string; machines: PlacedMachine[] };
export function publicFleetView(input: { state: GameState; revealFleetOnCompletion: boolean; fleetRevealed: boolean;
  commitment: string; seed: string; fleet: Fleet }): PublicFleetView;
```

## Shared (`@wm/shared/src/seed.ts`, not pure)

```ts
export function generateSeed(): string; // 32 lower-case hex chars from crypto.getRandomValues
```

## HTTP surface consumed (owned by `006-leaderboards-history-and-game-lifecycle`)

| Route | Fleet data allowed |
|---|---|
| `GET /api/v1/games/current`, `/games/:id`, `/games/history` | `fleetCommitment`, fleet composition from rules (types/lengths); never cells or seed |
| `GET /api/v1/games/:id/fleet` | `PublicFleetView` with `revealed: true` only for completed + revealed games; otherwise `404 FLEET_NOT_REVEALED` |
| `GET /api/v1/me/games/:id` | player's own hit/miss cells and destroyed machine types (from `PlayerResult`) |

## CLI scripts

```text
npm run geo:build -- --source <ne_10m_land.geojson> --region config/regions/<id>.json \
                     --out config/geo/<id>.land.geojson [--margin 1]
npm run mask:generate -- --region config/regions/<id>.json --land config/geo/<id>.land.geojson \
                     [--activity <csv>] [--overrides config/masks/<id>.overrides.json] \
                     --out config/masks/<id>.json --version <n> --generated-at <ISO> [--check] \
                     [--fleet config/rules/default.json]
```

Exit codes: `0` success / no drift; `1` validation failure (bad override, unknown cell, region invalid);
`2` `FLEET_PLACEMENT_IMPOSSIBLE` for the configured fleet; `3` drift detected in `--check`. Overwriting an existing mask file whose flags differ requires `--version` greater than the file's version (else exit 1).
Outputs alongside `--out`: `<id>.review.md`, `<id>.review.svg`.
