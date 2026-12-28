import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, computeFleetCommitment, generateFleet } from '@war-machines/game-engine';
import { expandModeChoice } from '@war-machines/shared';
import { clearSettingsCache } from '../src/services/settings.js';
import { runScheduled } from '../src/scheduled.js';
import { Client, emptyCells, importBody, qso, register, secretFleet, squareOf } from './helpers.js';

const DEC_10 = Date.UTC(2026, 11, 10, 12) / 1000;

describe('game lifecycle', () => {
  it('ranks live leaderboards with tie-breakers and hides suspended players', async () => {
    const a = await register('M0AAA');
    const b = await register('M0BBB');
    const c = await register('M0CCC');
    const s = await register('M0SSS');
    await a.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const tank = machines.find((m) => m.type === 'tank')!;
    const miss = emptyCells(rules, machines)[0]!;
    // A: destroys the tank (7). B: one hit (1). C: one hit but later than B (1). S: suspended.
    await a.client.post(
      '/imports',
      importBody([qso({ day: 2, grid: squareOf(tank.cells[0]!, rules) }), qso({ day: 3, grid: squareOf(tank.cells[1]!, rules) })]),
    );
    await b.client.post('/imports', importBody([qso({ day: 2, grid: squareOf(tank.cells[0]!, rules) })]));
    await c.client.post('/imports', importBody([qso({ day: 9, grid: squareOf(tank.cells[0]!, rules) })]));
    await s.client.post('/imports', importBody([qso({ day: 2, grid: squareOf(miss, rules) })]));
    await env.DB.prepare("UPDATE players SET status = 'suspended' WHERE callsign = 'M0SSS'").run();
    const anon = new Client();
    const lb = await anon.json(await anon.get('/games/2026-11/leaderboard'));
    expect(lb.provisional).toBe(true);
    // B and C tie on score, destroyed, hits and QSOs-to-final-score (1); the earlier
    // last-scoring timestamp decides: B (day 2) ranks above C (day 9).
    expect(lb.entries.map((e: { callsign: string; rank: number; score: number }) => [e.callsign, e.rank, e.score])).toEqual([
      ['M0AAA', 1, 7],
      ['M0BBB', 2, 1],
      ['M0CCC', 3, 1],
    ]);
    expect(lb.entries[0].achievements).toEqual(['first_destroyed']);
  });

  it('finalises after the grace period, freezes results, reveals the fleet and verifies the commitment', async () => {
    const p = await register('M0FIN');
    const game = await p.client.json(await p.client.get('/games/current'));
    const { rules, machines } = await secretFleet('2026-11');
    await p.client.post('/imports', importBody([qso({ grid: squareOf(machines[0]!.cells[0]!, rules) })]));

    const later = new Client(DEC_10);
    const g = await later.json(await later.get('/games/2026-11'));
    expect(g.state).toBe('completed');
    expect(g.fleetRevealed).toBe(true);
    const lb = await later.json(await later.get('/games/2026-11/leaderboard'));
    expect(lb.provisional).toBe(false);
    expect(lb.entries).toEqual([expect.objectContaining({ rank: 1, callsign: 'M0FIN', score: 1 })]);

    const reveal = await later.json(await later.get('/games/2026-11/fleet'));
    expect(reveal.machines.map((m: { cells: number[] }) => m.cells)).toEqual(machines.map((m) => m.cells));
    // Anyone can recompute the layout from the seed + rules and check the published commitment.
    const regenerated = generateFleet(reveal.seed, game.rules);
    expect(regenerated.map((m) => m.cells)).toEqual(machines.map((m) => m.cells));
    expect(await computeFleetCommitment(reveal.seed, regenerated)).toBe(game.fleetCommitment);

    // Completed games are immutable: late imports rejected, rebuild only verifies.
    p.client.now = DEC_10;
    const late = await p.client.json(await p.client.post('/imports', importBody([qso({ day: 20, grid: 'JO20' })])));
    expect(late.rejections).toEqual([{ index: -1, code: 'OUTSIDE_OPEN_GAMES' }]);
    const rebuild = await p.client.json(await p.client.post('/me/games/2026-11/rebuild', {}));
    expect(rebuild).toMatchObject({ rebuilt: false, verified: true });
    // Settings changes never alter the finalised game.
    await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('game.defaultRules', ?1, 0)")
      .bind(JSON.stringify({ ...game.rules, qsoAllowance: 10 }))
      .run();
    const after = await later.json(await later.get('/games/2026-11/rules'));
    expect(after.rulesHash).toBe(game.rulesHash);
  });

  it('keeps final standings for deleted players as "Deleted player"', async () => {
    const p = await register('M0DEL');
    await p.client.get('/games/current');
    await p.client.post('/imports', importBody([qso({ grid: 'JO20' })]));
    const later = new Client(DEC_10);
    await later.get('/games/2026-11'); // finalise
    await env.DB.prepare("UPDATE players SET status = 'deleted', callsign = 'DELETED-' || id WHERE callsign = 'M0DEL'").run();
    const lb = await later.json(await later.get('/games/2026-11/leaderboard'));
    expect(lb.entries[0].callsign).toBe('Deleted player');
  });

  it("shows each player's board once the month is final, without their contacts", async () => {
    const a = await register('M0BRD');
    const b = await register('M0OTH');
    await a.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const tank = machines.find((m) => m.type === 'tank')!;
    const miss = emptyCells(rules, machines)[0]!;
    await a.client.post(
      '/imports',
      importBody([
        qso({ day: 2, call: 'DL1ABC', grid: squareOf(tank.cells[0]!, rules) }),
        qso({ day: 3, call: 'DL2XYZ', grid: squareOf(tank.cells[1]!, rules) }),
        qso({ day: 4, call: 'F5SEC', grid: squareOf(miss, rules) }),
      ]),
    );
    await b.client.post('/imports', importBody([qso({ grid: squareOf(miss, rules) })]));

    // While the month is open: no boards, and the leaderboard says so.
    const anon = new Client();
    expect((await anon.json(await anon.get('/games/2026-11/leaderboard'))).boardsAvailable).toBe(false);
    expect((await anon.get('/games/2026-11/players/M0BRD')).status).toBe(403);

    const later = new Client(DEC_10);
    const lb = await later.json(await later.get('/games/2026-11/leaderboard'));
    expect(lb.boardsAvailable).toBe(true);
    const res = await later.get('/games/2026-11/players/m0brd');
    expect(res.status).toBe(200);
    const text = await res.text();
    // The worked callsigns and contact times stay private.
    expect(text).not.toMatch(/DL1ABC|DL2XYZ|F5SEC|shotBy|shotAt/);
    const board = JSON.parse(text);
    expect(board).toMatchObject({ callsign: 'M0BRD', rank: 1, counters: { score: 7, hits: 2, machinesDestroyed: 1, uniqueShots: 3 } });
    expect(board.cells[tank.cells[0]!]).toMatchObject({ state: 'destroyed', machineType: 'tank' });
    expect(board.cells[miss].state).toBe('miss');
    expect(board.fleetStatus.find((m: { type: string }) => m.type === 'tank').destroyed).toBe(true);
    expect((await later.get('/games/2026-11/players/M0NONE')).status).toBe(404);

    // Hidden fleet: no boards, since hits would give away where the machines were.
    await env.DB.prepare("UPDATE games SET fleet_revealed = 0 WHERE id = '2026-11'").run();
    expect((await later.json(await later.get('/games/2026-11/leaderboard'))).boardsAvailable).toBe(false);
    expect((await later.get('/games/2026-11/players/M0BRD')).status).toBe(403);
  });

  it('runs the daily cron idempotently: creates the month, finalises closed games, cleans up', async () => {
    const p = await register('M0CRON');
    await p.client.get('/games/current');
    await p.client.post('/imports', importBody([qso({ grid: 'JO20' })]));
    const first = await runScheduled(env, DEC_10);
    expect(first).toMatchObject({ currentGame: '2026-12', finalised: ['2026-11'] });
    const second = await runScheduled(env, DEC_10);
    expect(second).toMatchObject({ currentGame: '2026-12', finalised: [] });
    const games = await env.DB.prepare('SELECT id, finalised_at IS NOT NULL AS done FROM games ORDER BY id').all<{ id: string; done: number }>();
    expect(games.results).toEqual([
      { id: '2026-11', done: 1 },
      { id: '2026-12', done: 0 },
    ]);
  });

  it('deletes audit entries after 180 days, keeping the public rule history', async () => {
    const DAY = 86_400;
    const add = (at: number, action: string, subject: string) =>
      env.DB.prepare("INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (?1, 'organiser', ?2, ?3, '{}')").bind(at, action, subject);
    await env.DB.batch([
      add(DEC_10 - 181 * DAY, 'player.register', 'M0OLD'),
      add(DEC_10 - 180 * DAY, 'player.register', 'M0EDGE'),
      add(DEC_10 - 181 * DAY, 'game.set_modes', '2026-05'),
      add(DEC_10 - 181 * DAY, 'game.set_locator_rule', '2026-05'),
    ]);
    expect(await runScheduled(env, DEC_10)).toMatchObject({ auditDeleted: 1 });
    const left = await env.DB.prepare('SELECT action, subject FROM audit_log WHERE at <= ?1 ORDER BY id')
      .bind(DEC_10 - 180 * DAY)
      .all();
    expect(left.results).toEqual([
      { action: 'player.register', subject: 'M0EDGE' },
      { action: 'game.set_modes', subject: '2026-05' },
      { action: 'game.set_locator_rule', subject: '2026-05' },
    ]);
  });

  it('lists history with player counts', async () => {
    const p = await register('M0HIS');
    await p.client.get('/games/current');
    await p.client.post('/imports', importBody([qso({ grid: 'JO20' })]));
    const later = new Client(DEC_10);
    await later.get('/games/current');
    const h = await later.json(await later.get('/games/history'));
    expect(h.games.map((g: { id: string; state: string; playerCount: number }) => [g.id, g.state, g.playerCount])).toEqual([
      ['2026-12', 'active', 0],
      ['2026-11', 'completed', 1],
    ]);
  });

  describe('mode groups (spec 019)', () => {
    async function createWith(template: object) {
      await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('game.defaultRules', ?1, 0)").bind(JSON.stringify(template)).run();
      clearSettingsCache();
      const p = await register('M0GRP');
      const game = await p.client.json(await p.client.get('/games/current'));
      clearSettingsCache();
      return game.rules;
    }

    it("expands the template's group choice again when it creates a month (research R6)", async () => {
      // A stale list, as saved before a kit upgrade: the month gets today's members, not this.
      const rules = await createWith({ ...DEFAULT_RULES, modeChoice: ['phone'], modes: ['SSB'] });
      expect(rules.modeChoice).toEqual(['phone']);
      expect(rules.modes).toEqual(expandModeChoice(['phone']).modes);
    });

    it('creates exactly the rules it did before from a template without groups', async () => {
      const rules = await createWith({ ...DEFAULT_RULES, modes: ['FT8', 'FT4'] });
      expect(rules.modes).toEqual(['FT8', 'FT4']);
      expect(rules).not.toHaveProperty('modeChoice');
    });
  });
});
