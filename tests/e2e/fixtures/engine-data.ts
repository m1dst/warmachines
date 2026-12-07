/**
 * Prints, as JSON, the engine-derived parts of the end-of-game fixtures: rules, a fleet generated
 * from a seed, its commitment, and every cell's label and square. Run with tsx (Playwright cannot
 * load the engine, which imports radio-kit's TypeScript from node_modules).
 * Usage: tsx tests/e2e/fixtures/engine-data.ts '<json: { [key]: { seed, rules?: Partial<GameRules> } }>'
 */
import type { GameRules } from '@war-machines/shared';
import { DEFAULT_RULES, cellLabel, cellSquare, computeFleetCommitment, generateFleet } from '@war-machines/game-engine';

const request = JSON.parse(process.argv[2] ?? '{}') as Record<string, { seed: string; rules?: Partial<GameRules> }>;
const out: Record<string, unknown> = {};
for (const [key, v] of Object.entries(request)) {
  const rules: GameRules = { ...DEFAULT_RULES, ...v.rules };
  const fleet = generateFleet(v.seed, rules);
  const n = rules.region.cols * rules.region.rows;
  out[key] = {
    rules,
    fleet,
    commitment: await computeFleetCommitment(v.seed, fleet),
    labels: Array.from({ length: n }, (_, i) => cellLabel(i, rules.region)),
    squares: Array.from({ length: n }, (_, i) => cellSquare(i, rules.region)),
  };
}
process.stdout.write(JSON.stringify(out));
