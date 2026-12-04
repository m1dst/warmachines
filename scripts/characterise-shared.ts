/**
 * Spec 011 (adopt radio-kit) stage 0: snapshots of what War Machines' log reading, normalisation,
 * station resolution, fingerprints, callsign rules and random numbers give today, for synthetic
 * inputs only. Captured at 048f1ea before anything moves to the kit, then compared after each
 * stage by scripts/test/characterisation.test.ts (and in the kit by its own copy).
 *
 * Run: npx tsx scripts/characterise-shared.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { characterise, INPUTS, OUT_DIR } from './test/characterisation-core.js';

const COMMIT = '048f1ea';

mkdirSync(OUT_DIR, { recursive: true });
const snapshots = characterise(readFileSync(INPUTS.adif), readFileSync(INPUTS.callsigns, 'utf8'));
for (const [name, outputs] of Object.entries(snapshots)) {
  const file = new URL(`${name}.json`, OUT_DIR);
  writeFileSync(file, JSON.stringify({ capturedAt: COMMIT, ...outputs }, null, 2) + '\n');
  console.log(`wrote ${file.pathname}`);
}
