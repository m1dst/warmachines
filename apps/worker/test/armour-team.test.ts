/** Armoured machines, team months and hidden fleets through the Worker (ADR-0021). */
import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '@war-machines/game-engine';
import type { GameRules } from '@war-machines/shared';
import { clearSettingsCache } from '../src/services/settings.js';
import { Client, importBody, qso, register, secretFleet, squareOf } from './helpers.js';

const DEC_10 = Date.UTC(2026, 11, 10, 12) / 1000;

async function month(extra: Partial<GameRules>) {
  await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('game.defaultRules', ?1, 0)")
    .bind(JSON.stringify({ ...DEFAULT_RULES, ...extra }))
    .run();
  clearSettingsCache();
}

describe('armour, team months and hidden fleets', () => {
  afterEach(() => clearSettingsCache());

  it('team month: two players share each square, both score and both get the destroy bonus', async () => {
    await month({ hitMode: 'team', armour: 2 });
    const a = await register('M0TMA');
    const b = await register('M0TMB');
    await a.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    expect(rules).toMatchObject({ hitMode: 'team', armour: 2 });
    const tank = machines.find((m) => m.type === 'tank')!;
    const [s1, s2] = tank.cells.map((c) => squareOf(c, rules));
    await a.client.post('/imports', importBody([qso({ day: 2, grid: s1 }), qso({ day: 3, grid: s2 })]));
    const half = await a.client.json(await a.client.get('/me/games/2026-11'));
    expect(half.counters).toMatchObject({ hits: 2, machinesDestroyed: 0 });
    expect(half.cells[tank.cells[0]!]).toMatchObject({ state: 'hit', hitBy: ['M0TMA'], damage: { hits: 1, needed: 2 } });

    await b.client.post('/imports', importBody([qso({ day: 4, grid: s1 }), qso({ day: 5, grid: s2 })]));
    const bonus = rules.scoring.destroyBonus;
    // B's upload recomputed A too: both hit both squares, so both share the destroyed tank.
    for (const p of [a, b]) {
      const board = await p.client.json(await p.client.get('/me/games/2026-11'));
      expect(board.counters).toMatchObject({ hits: 2, machinesDestroyed: 1, score: 2 + bonus });
      expect(board.cells[tank.cells[1]!]).toMatchObject({ state: 'destroyed', machineType: 'tank', hitBy: ['M0TMA', 'M0TMB'] });
    }
  });

  it('individual armoured month: a second station in the square lands the second hit', async () => {
    await month({ armour: 2 });
    const p = await register('M0ARM');
    await p.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const square = squareOf(machines[0]!.cells[0]!, rules);
    await p.client.post('/imports', importBody([qso({ day: 2, call: 'DL1AA', grid: square }), qso({ day: 3, call: 'DL1AA', grid: square })]));
    let board = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(board.counters).toMatchObject({ hits: 1, duplicateSquareContacts: 1 });
    expect(board.cells[machines[0]!.cells[0]!].damage).toEqual({ hits: 1, needed: 2 });
    await p.client.post('/imports', importBody([qso({ day: 4, call: 'DL2BB', grid: square })]));
    board = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(board.counters).toMatchObject({ hits: 2 });
    expect(board.cells[machines[0]!.cells[0]!].damage).toEqual({ hits: 2, needed: 2 });
  });

  it('upload deadline: late contacts are ignored, re-uploads keep the original receipt time', async () => {
    await month({ uploadWithinHours: 24 });
    const p = await register('M0DLN'); // the test clock is 2026-11-15 12:00 UTC
    await p.client.get('/games/current');
    const recent = qso({ day: 15, time: '0900', grid: 'JO20' }); // 3 hours ago: on time
    const old = qso({ day: 10, time: '0900', grid: 'JO30' }); // 5 days ago: late
    await p.client.post('/imports', importBody([recent, old]));
    let board = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(board.counters).toMatchObject({ consumedQsos: 1, lateUploads: 1 });
    expect(board.game.rules.uploadWithinHours).toBe(24);
    // Two days later the same file again: the recent contact keeps its original, on-time receipt.
    p.client.now += 2 * 24 * 3600;
    await p.client.post('/imports', importBody([recent, old], { mode: 'replace', scopes: ['2026-11'] }));
    board = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(board.counters).toMatchObject({ consumedQsos: 1, lateUploads: 1 });
  });

  it('hidden fleet: the make-up stays secret until a machine is destroyed or the month is final', async () => {
    await month({ hideFleet: true });
    const p = await register('M0HID');
    const anon = new Client();
    const game = await anon.json(await anon.get('/games/current'));
    expect(game.rules.fleet).toEqual([]);
    expect(game.rules.hideFleet).toBe(true);
    expect(game.rulesHash).toBeNull();
    expect((await anon.json(await anon.get('/games/2026-11/rules'))).rules.fleet).toEqual([]);

    const { rules, machines } = await secretFleet('2026-11');
    let board = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(board.fleetStatus).toEqual([]);
    expect(board.game.rules.fleet).toEqual([]);
    const tank = machines.find((m) => m.type === 'tank')!;
    await p.client.post('/imports', importBody(tank.cells.map((c, i) => qso({ day: 2 + i, grid: squareOf(c, rules) }))));
    board = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(board.fleetStatus).toEqual([expect.objectContaining({ type: 'tank', destroyed: true })]);

    // Once final, the full rules and their hash are public again.
    const later = new Client(DEC_10);
    const done = await later.json(await later.get('/games/2026-11'));
    expect(done.state).toBe('completed');
    expect(done.rules.fleet).toHaveLength(DEFAULT_RULES.fleet.length);
    expect(done.rulesHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
