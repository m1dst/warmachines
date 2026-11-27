/**
 * npm run fixtures — regenerates committed synthetic fixtures (no real data).
 */
import { writeFileSync } from 'node:fs';
import { generateSyntheticQsos } from '@war-machines/game-engine';

const qsos = generateSyntheticQsos({ seed: 'fixture-v1', stations: 8, months: ['2026-09', '2026-10', '2026-11'] });
const header = 'PartitionKey|Callsign|QsoDate|Mode|BandTx|Frequency|GridSquare';
const lines = qsos.map((q) => {
  const d = q.input.date;
  const t = q.input.time;
  const iso = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}Z`;
  return [q.player, q.input.call, iso, q.input.mode, q.input.band?.toUpperCase() ?? '', '', q.input.grid ?? ''].join('|');
});
writeFileSync('tests/fixtures/synthetic/club-sample.csv', [header, ...lines].join('\n') + '\n');
console.log(`Wrote tests/fixtures/synthetic/club-sample.csv (${lines.length} QSOs, synthetic)`);
