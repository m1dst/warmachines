/**
 * The organiser area gives away nothing hidden (spec 020, FR-2021, SC-2004). Organisers also play.
 * Every address is read in every kind of month, then the month's fleet is swapped for another and
 * every result recalculated: nothing an organiser is sent may differ by a byte.
 */
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, generateFleet } from '@war-machines/game-engine';
import type { GameRules } from '@war-machines/shared';
import { router } from '../src/routes/index.js';
import { clearSettingsCache } from '../src/services/settings.js';
import { Client, importBody, makeOrganiser, qso, register, secretFleet, setHandicap, squareOf } from './helpers.js';

const MONTHS: Record<string, Partial<GameRules>> = {
  normal: {},
  fog: { fog: 'fog' },
  'thick fog': { fog: 'thick' },
  'hidden fleet': { hideFleet: true },
  team: { hitMode: 'team', armour: 2 },
  'shared hits': { hitMode: 'shared' },
};

/** Every GET address, with each account's id, and the list's filters. New routes join by themselves. */
function addresses(ids: number[]): string[] {
  const paths = router
    .list()
    .filter((r) => r.startsWith('GET /organiser'))
    .map((r) => r.slice(4));
  return [
    ...paths.flatMap((p) => (p.includes(':id') ? ids.map((id) => p.replace(':id', String(id))) : [p])),
    ...['handicap', 'organiser', 'no-key'].map((l) => `/organiser/accounts?label=${l}`),
  ];
}

async function readAll(client: Client, ids: number[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const path of addresses(ids)) {
    const res = await client.get(path);
    expect(res.status, path).toBe(200);
    out[path] = await res.text();
  }
  return out;
}

const scores = async () =>
  JSON.stringify((await env.DB.prepare('SELECT player_id, score, hits, machines_destroyed FROM game_results ORDER BY player_id').all()).results);

describe('nothing hidden reaches an organiser', () => {
  for (const [name, extra] of Object.entries(MONTHS))
    it(`${name} month`, async () => {
      await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value_json, updated_at) VALUES ('game.defaultRules', ?1, 0)")
        .bind(JSON.stringify({ ...DEFAULT_RULES, ...extra }))
        .run();
      clearSettingsCache();
      const players = [await register('M0ORG'), await register('M0THK'), await register('M0FOG'), await register('M0PLN')];
      await makeOrganiser('M0ORG');
      await setHandicap('M0THK', 'thick');
      await setHandicap('M0FOG', 'fog');
      await players[0]!.client.get('/games/current');
      const { rules, machines, seed } = await secretFleet('2026-11');
      // Everyone hits the first machine, so results exist to be given away.
      for (const { client } of players) {
        const res = await client.post('/imports', importBody(machines[0]!.cells.map((cell, i) => qso({ day: 2 + i, grid: squareOf(cell, rules) }))));
        expect(res.status).toBe(200);
      }
      const ids = (await env.DB.prepare('SELECT id FROM players ORDER BY id').all<{ id: number }>()).results.map((r) => r.id);
      const before = await readAll(players[0]!.client, ids);
      const scored = await scores();
      for (const [path, text] of Object.entries(before)) {
        expect(text, path).not.toContain(seed);
        expect(text, path).not.toMatch(/"(hits|machinesDestroyed|machines|seed|shots|destroyed|fleetSeed)"/);
      }
      for (const id of ids) expect(JSON.parse(before[`/organiser/accounts/${id}`]!)).toMatchObject({ results: [] });

      const other = generateFleet('another seed altogether', rules);
      expect(other.map((m) => m.cells)).not.toEqual(machines.map((m) => m.cells));
      await env.DB.batch([
        env.DB.prepare("UPDATE games SET fleet_seed = 'another seed altogether' WHERE id = '2026-11'"),
        ...other.map((m) =>
          env.DB.prepare("UPDATE machines SET cells_json = ?2 WHERE game_id = '2026-11' AND ordinal = ?1").bind(m.ordinal, JSON.stringify(m.cells)),
        ),
      ]);
      for (const { client } of players) expect((await client.post('/me/games/2026-11/rebuild')).status).toBe(200);
      expect(await scores()).not.toBe(scored); // the swap did change what is hidden
      expect(await readAll(players[0]!.client, ids)).toEqual(before);
    }, 30_000);
});
