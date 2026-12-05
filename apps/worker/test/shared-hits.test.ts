/** Shared-hits months end to end through the Worker (spec 010, ADR-0016). */
import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '@war-machines/game-engine';
import { clearSettingsCache } from '../src/services/settings.js';
import { importBody, qso, register, secretFleet, squareOf } from './helpers.js';

async function sharedMonth() {
  await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('game.defaultRules', ?1, 0)")
    .bind(JSON.stringify({ ...DEFAULT_RULES, hitMode: 'shared' }))
    .run();
  clearSettingsCache();
}

describe('shared hits (first come, first served)', () => {
  afterEach(() => clearSettingsCache());

  it('gives the hit to the earlier QSO, updates both players and shows the claimer to the other', async () => {
    await sharedMonth();
    const a = await register('M0AAA');
    const b = await register('M0BBB');
    await a.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    expect(rules.hitMode).toBe('shared');
    const tank = machines.find((m) => m.type === 'tank')!;
    const square = squareOf(tank.cells[0]!, rules);

    // A uploads first, but B made the contact earlier on the air.
    await a.client.post('/imports', importBody([qso({ day: 10, time: '1200', grid: square })]));
    expect((await a.client.json(await a.client.get('/me/games/2026-11'))).counters).toMatchObject({ hits: 1 });
    await b.client.post('/imports', importBody([qso({ day: 3, time: '0900', grid: square })]));
    expect((await b.client.json(await b.client.get('/me/games/2026-11'))).counters).toMatchObject({ hits: 1 });

    // A's stored result was recomputed by B's upload: A's contact is now "taken".
    const stored = await env.DB.prepare(
      "SELECT p.callsign, r.hits, r.score FROM game_results r JOIN players p ON p.id = r.player_id WHERE r.game_id = '2026-11' ORDER BY p.callsign",
    ).all<{ callsign: string; hits: number; score: number }>();
    expect(stored.results).toEqual([
      { callsign: 'M0AAA', hits: 0, score: 0 },
      { callsign: 'M0BBB', hits: 1, score: 1 },
    ]);

    const boardA = await a.client.json(await a.client.get('/me/games/2026-11'));
    expect(boardA.counters).toMatchObject({ hits: 0, takenSquares: 1, consumedQsos: 1 });
    expect(boardA.cells[tank.cells[0]!]).toMatchObject({ state: 'hit', claimedBy: 'M0BBB' });
    const boardB = await b.client.json(await b.client.get('/me/games/2026-11'));
    expect(boardB.cells[tank.cells[0]!]).toMatchObject({ state: 'hit' });
    expect(boardB.cells[tank.cells[0]!].claimedBy).toBeUndefined(); // B's own hit
    // Unhit machine squares stay hidden from everyone.
    expect(boardA.cells[tank.cells[1]!]).toMatchObject({ state: 'unplayed' });
    expect(boardA.cells[tank.cells[1]!].machineName).toBeUndefined();
  });

  it('shows a machine destroyed by others as destroyed, with the bonus to the last hitter', async () => {
    await sharedMonth();
    const a = await register('M0CCC');
    const b = await register('M0DDD');
    await a.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const tank = machines.find((m) => m.type === 'tank')!;
    await a.client.post('/imports', importBody([qso({ day: 2, grid: squareOf(tank.cells[0]!, rules) })]));
    await b.client.post('/imports', importBody([qso({ day: 4, grid: squareOf(tank.cells[1]!, rules) })]));
    const boardA = await a.client.json(await a.client.get('/me/games/2026-11'));
    expect(boardA.counters).toMatchObject({ hits: 1, machinesDestroyed: 0, score: 1 });
    expect(boardA.cells[tank.cells[1]!]).toMatchObject({ state: 'destroyed', machineType: 'tank', claimedBy: 'M0DDD' });
    expect(boardA.fleetStatus.find((m: { type: string }) => m.type === 'tank').destroyed).toBe(true);
    const boardB = await b.client.json(await b.client.get('/me/games/2026-11'));
    expect(boardB.counters).toMatchObject({ hits: 1, machinesDestroyed: 1, score: 1 + rules.scoring.destroyBonus });
  });

  it('leaves individual months unchanged: both players hit the same square', async () => {
    const a = await register('M0EEE');
    const b = await register('M0FFF');
    await a.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    expect(rules.hitMode).toBeUndefined();
    const square = squareOf(machines[0]!.cells[0]!, rules);
    await a.client.post('/imports', importBody([qso({ day: 10, grid: square })]));
    await b.client.post('/imports', importBody([qso({ day: 3, grid: square })]));
    const boardA = await a.client.json(await a.client.get('/me/games/2026-11'));
    expect(boardA.counters).toMatchObject({ hits: 1, takenSquares: 0 });
    expect(boardA.cells[machines[0]!.cells[0]!].claimedBy).toBeUndefined();
  });
});
