/**
 * Replacement games (spec 015, ADR-0025): a game ended part-way through the month and replaced by
 * another that runs to the month end. Lookups go by window, not by month id.
 */
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { GameRules } from '@war-machines/shared';
import { parseGameId, replacementId } from '@war-machines/shared';
import { buildGameCreation, gameForQso, getGame, maybeFinalise, type GameRow } from '../src/services/games.js';
import { runScheduled } from '../src/scheduled.js';
import { Client, importBody, qso, register, secretFleet, squareOf } from './helpers.js';

const DEC_5 = Date.UTC(2026, 11, 5, 12) / 1000;
/** The replacement moment used throughout: 10 December 2026, 14:00 UTC. */
const T = Date.UTC(2026, 11, 10, 14) / 1000;
const JAN_1 = Date.UTC(2027, 0, 1) / 1000;

/**
 * Test-only mirror of `admin game replace` (scripts/admin.ts): shortens and finalises the old game,
 * then creates the replacement from `at` to the month end with the old rules plus `changes`.
 */
async function replaceGame(oldId: string, at: number, changes: Partial<GameRules> = {}): Promise<string> {
  const old = (await getGame(env.DB, oldId))!;
  await env.DB.prepare('UPDATE games SET ends_at = ?2, submission_closes_at = ?2 WHERE id = ?1').bind(oldId, at).run();
  await maybeFinalise(env.DB, (await getGame(env.DB, oldId))!, at);
  const { monthId, seq } = parseGameId(oldId)!;
  const id = replacementId(monthId, seq + 1);
  const { statements } = await buildGameCreation(env.DB, monthId, { ...(JSON.parse(old.rules_json) as GameRules), ...changes }, at, 'organiser', {
    id,
    start: at,
    replacesGameId: oldId,
  });
  await env.DB.batch(statements);
  return id;
}

async function startDecember(): Promise<void> {
  const c = new Client(DEC_5);
  expect((await c.json(await c.get('/games/current'))).id).toBe('2026-12');
}

describe('replacement games: lookups by window', () => {
  it('makes the replacement the current game and the only open one', async () => {
    await startDecember();
    expect(await replaceGame('2026-12', T, { armour: 2 })).toBe('2026-12b');
    const c = new Client(T + 3600);
    const current = await c.json(await c.get('/games/current'));
    expect(current.id).toBe('2026-12b');
    expect(current.startsAt).toBe('2026-12-10T14:00:00Z');
    expect(current.endsAt).toBe('2027-01-01T00:00:00Z');
    expect(current.submissionClosesAt).toBe('2027-01-04T00:00:00Z');
    expect(current.state).toBe('active');
    expect(current.rules.armour).toBe(2);
    const config = await c.json(await c.get('/config'));
    expect(config.currentGameId).toBe('2026-12b');
    expect(config.openGames.map((g: { id: string }) => g.id)).toEqual(['2026-12b']);
    const old = await c.json(await c.get('/games/2026-12'));
    expect(old.state).toBe('completed');
    expect(old.endsAt).toBe('2026-12-10T14:00:00Z');
  });

  it('a replacement can itself be replaced', async () => {
    await startDecember();
    await replaceGame('2026-12', T);
    expect(await replaceGame('2026-12b', T + 86400)).toBe('2026-12c');
    const c = new Client(T + 2 * 86400);
    expect((await c.json(await c.get('/games/current'))).id).toBe('2026-12c');
  });

  it('gameForQso picks the open game whose window holds the contact', () => {
    const g = (id: string, start: number, end: number) => ({ id, starts_at: start, ends_at: end }) as GameRow;
    const open = [g('2026-11', Date.UTC(2026, 10, 1) / 1000, Date.UTC(2026, 11, 1) / 1000), g('2026-12b', T, JAN_1)];
    expect(gameForQso(open, T)?.id).toBe('2026-12b');
    expect(gameForQso(open, JAN_1 - 1)?.id).toBe('2026-12b');
    expect(gameForQso(open, T - 1)).toBeUndefined();
    expect(gameForQso(open, JAN_1)).toBeUndefined();
    expect(gameForQso(open, Date.UTC(2026, 10, 20) / 1000)?.id).toBe('2026-11');
  });

  it('a replacement finalised early stays current, completed, rather than the month first game', async () => {
    await startDecember();
    await replaceGame('2026-12', T);
    await env.DB.prepare('UPDATE games SET finalised_at = ?2 WHERE id = ?1')
      .bind('2026-12b', T + 86400)
      .run();
    const c = new Client(T + 2 * 86400);
    const current = await c.json(await c.get('/games/current'));
    expect(current.id).toBe('2026-12b');
    expect(current.state).toBe('completed');
    expect(current.endedEarly).toBe(true);
    expect((await c.json(await c.get('/config'))).currentGameId).toBe('2026-12b');
  });

  it('without a replacement, the month game is current exactly as before', async () => {
    const c = new Client(DEC_5);
    expect((await c.json(await c.get('/config'))).currentGameId).toBe('2026-12');
    expect((await c.json(await c.get('/games/current'))).id).toBe('2026-12');
  });
});

describe('replacement games: uploads', () => {
  it('stores only contacts made after the replacement, in the replacement, with its own allowance and armour', async () => {
    await startDecember();
    await replaceGame('2026-12', T, { armour: 2 });
    const { client } = await register('M0REP', T + 3600);
    const { rules, machines } = await secretFleet('2026-12b');
    expect(rules.armour).toBe(2);
    const target = machines[0]!.cells[0]!;
    const res = await client.post(
      '/imports',
      importBody([
        qso({ month: '202612', day: 5, grid: squareOf(target, rules) }),
        qso({ month: '202612', day: 10, time: '135900', grid: squareOf(target, rules) }),
        qso({ month: '202612', day: 10, time: '140000', grid: squareOf(target, rules) }),
      ]),
    );
    expect(res.status).toBe(200);
    const body = await client.json(res);
    expect(body.batch.accepted).toBe(1);
    expect(body.rejections.map((r: { code: string }) => r.code)).toEqual(['OUTSIDE_OPEN_GAMES', 'OUTSIDE_OPEN_GAMES']);
    const stored = await env.DB.prepare('SELECT game_id, qso_at FROM qsos').all<{ game_id: string; qso_at: number }>();
    expect(stored.results).toEqual([{ game_id: '2026-12b', qso_at: T }]);
    const me = await client.json(await client.get('/me/games/2026-12b'));
    // One hit on an armour-2 square: damaged, not knocked out; still scores a hit point.
    expect(me.counters.hits).toBe(1);
    expect(me.counters.consumedQsos).toBe(1);
    expect(me.counters.remainingAllowance).toBe(249);
    expect(me.counters.machinesDestroyed).toBe(0);
  });
});

describe('replacement games: what players and visitors see', () => {
  it('names the games apart, links them both ways and keeps the new fleet secret', async () => {
    await startDecember();
    await replaceGame('2026-12', T, { armour: 2 });
    const c = new Client(T + 3600);
    const list = await c.json(await c.get('/games/history'));
    const games = (list.games ?? list) as {
      id: string;
      name: string;
      sequence: number;
      replacesGameId: string | null;
      replacedByGameId: string | null;
      endedEarly: boolean;
    }[];
    const byId = new Map(games.map((g) => [g.id, g]));
    expect(byId.get('2026-12b')).toMatchObject({
      name: 'December 2026 (game 2)',
      sequence: 2,
      replacesGameId: '2026-12',
      replacedByGameId: null,
      endedEarly: false,
    });
    expect(byId.get('2026-12')).toMatchObject({ name: 'December 2026', sequence: 1, replacesGameId: null, replacedByGameId: '2026-12b', endedEarly: true });
    const detail = await c.json(await c.get('/games/2026-12b'));
    expect(detail).toMatchObject({ name: 'December 2026 (game 2)', replacesGameId: '2026-12' });
    const config = await c.json(await c.get('/config'));
    expect(config.previousGameId).toBe('2026-12');

    // Principle V: nothing a player or visitor can fetch about the running replacement reveals its fleet.
    const { seed, machines } = await secretFleet('2026-12b');
    const { client } = await register('M0SEE', T + 3600);
    const bodies = await Promise.all(
      ['/games/2026-12b', '/games/current', '/games/2026-12b/leaderboard', '/config', '/games/history'].map(async (path) =>
        JSON.stringify(await (await c.get(path)).json()),
      ),
    );
    bodies.push(JSON.stringify(await (await client.get('/me/games/2026-12b')).json()));
    expect((await c.get('/games/2026-12b/fleet')).status).not.toBe(200);
    for (const b of bodies) {
      expect(b).not.toContain(seed);
      for (const m of machines) expect(b).not.toContain(`"cells":${JSON.stringify(m.cells)}`);
    }
  });

  it('refuses malformed game ids', async () => {
    const c = new Client(T);
    expect((await c.get('/games/2026-12j')).status).toBe(400);
    expect((await c.get('/games/2026-13')).status).toBe(400);
    expect((await c.get('/games/2026-12c')).status).toBe(404);
  });
});

describe('replacement games: the monthly cycle carries on', () => {
  it('creates next month on 1 January and finalises the replacement after its grace days', async () => {
    await startDecember();
    await replaceGame('2026-12', T, { armour: 2 });
    const { client } = await register('M0CYC', T + 3600);
    const { rules, machines } = await secretFleet('2026-12b');
    await client.post('/imports', importBody([qso({ month: '202612', day: 10, time: '143000', grid: squareOf(machines[0]!.cells[0]!, rules) })]));

    const newYear = await runScheduled(env, JAN_1 + 300);
    expect(newYear.currentGame).toBe('2027-01');
    expect(newYear.finalised).toEqual([]);
    const c = new Client(JAN_1 + 600);
    expect((await c.json(await c.get('/config'))).currentGameId).toBe('2027-01');
    // In grace the replacement still takes December uploads made after it started.
    expect((await c.json(await c.get('/config'))).openGames.map((g: { id: string }) => g.id)).toEqual(['2026-12b', '2027-01']);

    const afterGrace = await runScheduled(env, JAN_1 + 3 * 86400 + 300);
    expect(afterGrace.finalised).toEqual(['2026-12b']);
    const later = new Client(JAN_1 + 3 * 86400 + 600);
    const g = await later.json(await later.get('/games/2026-12b'));
    expect(g.state).toBe('completed');
    expect(g.endedEarly).toBe(false);
    const lb = await later.json(await later.get('/games/2026-12b/leaderboard'));
    expect(lb.entries).toEqual([expect.objectContaining({ rank: 1, callsign: 'M0CYC', score: 1 })]);
    expect((await later.get('/games/2026-12b/summary')).status).toBe(200);
  });
});
