import { SELF, env } from 'cloudflare:test';
import { expect } from 'vitest';
import type { GameRules, QsoInput } from '@war-machines/shared';
import { cellSquare } from '@war-machines/game-engine';

export const ORIGIN = 'https://wm.test';
/** 2026-11-15T12:00:00Z — mid-month default clock for tests. */
export const NOV_15 = Date.UTC(2026, 10, 15, 12) / 1000;

let ipCounter = 0;

export class Client {
  cookie: string | null = null;
  readonly ip = `198.51.100.${(ipCounter++ % 250) + 1}`;
  constructor(public now = NOV_15) {}

  async request(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<Response> {
    const headers: Record<string, string> = { 'X-WM-Test-Now': String(this.now), 'CF-Connecting-IP': this.ip, ...extra };
    if (this.cookie) headers.Cookie = this.cookie;
    if (body !== undefined) {
      headers['Content-Type'] ??= 'application/json';
      headers.Origin ??= ORIGIN;
    } else if (method !== 'GET') {
      headers.Origin ??= ORIGIN;
    }
    const res = await SELF.fetch(`${ORIGIN}/api/v1${path}`, {
      method,
      headers,
      body: body === undefined ? (method === 'GET' || method === 'HEAD' ? undefined : '{}') : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const set = res.headers.get('Set-Cookie');
    if (set) {
      const m = /__Host-wm_session=([^;]*)/.exec(set);
      if (m) this.cookie = m[1] ? `__Host-wm_session=${m[1]}` : null;
    }
    return res;
  }
  get(path: string, extra?: Record<string, string>) {
    return this.request('GET', path, undefined, extra);
  }
  post(path: string, body?: unknown, extra?: Record<string, string>) {
    return this.request('POST', path, body ?? {}, extra);
  }
  async json<T = any>(res: Response): Promise<T> {
    return (await res.json()) as T;
  }
}

export async function register(callsign: string, now = NOV_15): Promise<{ client: Client; accessKey: string }> {
  const client = new Client(now);
  const res = await client.post('/auth/register', { callsign });
  if (res.status !== 201) throw new Error(`register ${callsign} failed: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { accessKey: string };
  return { client, accessKey: body.accessKey };
}

let seq = 0;
/** A valid FT8 record on 2026-11-<day> at the given UTC time. */
export function qso(
  opts: { day?: number; time?: string; grid?: string | undefined; call?: string; band?: string; station?: string; month?: string } = {},
): QsoInput {
  seq++;
  const month = opts.month ?? '202611';
  return {
    call: opts.call ?? `DL${(seq % 9) + 1}A${String.fromCharCode(65 + (seq % 26))}${String.fromCharCode(65 + (Math.floor(seq / 26) % 26))}`,
    date: `${month}${String(opts.day ?? 2).padStart(2, '0')}`,
    time: opts.time ?? `12${String(seq % 60).padStart(2, '0')}00`,
    mode: 'FT8',
    band: opts.band ?? '20m',
    ...(opts.station ? { station: opts.station } : {}),
    ...(opts.grid !== undefined ? { grid: opts.grid } : {}),
  };
}

export function importBody(
  records: QsoInput[],
  extra: Partial<{ importToken: string; batchIndex: number; batchCount: number; mode: 'merge' | 'replace'; scopes: string[] }> = {},
) {
  return {
    importToken: extra.importToken ?? crypto.randomUUID(),
    batchIndex: extra.batchIndex ?? 0,
    batchCount: extra.batchCount ?? 1,
    mode: extra.mode ?? 'merge',
    records,
    ...(extra.scopes ? { scopes: extra.scopes } : {}),
  };
}

/** Reads the secret fleet straight from D1 (test-only) so tests can aim real shots. */
export async function secretFleet(gameId: string): Promise<{ rules: GameRules; machines: { ordinal: number; cells: number[]; type: string }[]; seed: string }> {
  const g = await env.DB.prepare('SELECT rules_json, fleet_seed FROM games WHERE id = ?1').bind(gameId).first<{ rules_json: string; fleet_seed: string }>();
  if (!g) throw new Error('game missing');
  const { results } = await env.DB.prepare('SELECT ordinal, type, cells_json FROM machines WHERE game_id = ?1 ORDER BY ordinal')
    .bind(gameId)
    .all<{ ordinal: number; type: string; cells_json: string }>();
  return {
    rules: JSON.parse(g.rules_json),
    seed: g.fleet_seed,
    machines: results.map((m) => ({ ordinal: m.ordinal, type: m.type, cells: JSON.parse(m.cells_json) })),
  };
}

/** Sets (or with null clears) a player's fog handicap straight in D1 (spec 018), as `player handicap` does. */
export async function setHandicap(callsign: string, handicap: 'fog' | 'thick' | null, now = NOV_15): Promise<void> {
  await env.DB.prepare('UPDATE players SET fog_handicap = ?2, fog_handicap_set_at = ?3 WHERE callsign = ?1')
    .bind(callsign.toUpperCase(), handicap, handicap === null ? null : now)
    .run();
}

/** Small deterministic generator (mulberry32), so a failing seed can be replayed. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function squareOf(cell: number, rules: GameRules): string {
  return cellSquare(cell, rules.region);
}

export function emptyCells(rules: GameRules, machines: { cells: number[] }[]): number[] {
  const used = new Set(machines.flatMap((m) => m.cells));
  return Array.from({ length: rules.region.cols * rules.region.rows }, (_, i) => i).filter((i) => !used.has(i));
}

/** Makes a registered player an organiser straight in D1 (spec 020), and returns the player's id. */
export async function makeOrganiser(callsign: string, now = NOV_15): Promise<number> {
  const row = await env.DB.prepare(
    "INSERT INTO organisers (player_id, granted_at, granted_by) SELECT id, ?2, 'organiser' FROM players WHERE callsign = ?1 RETURNING player_id",
  )
    .bind(callsign.toUpperCase(), now)
    .first<{ player_id: number }>();
  if (!row) throw new Error(`no player ${callsign}`);
  return row.player_id;
}

/** A player as `game load` creates them: active, with no credentials (ADR-0032). Returns the id. */
export async function loadedPlayer(callsign: string, now = NOV_15): Promise<number> {
  const row = await env.DB.prepare("INSERT INTO players (callsign, status, created_at, updated_at) VALUES (?1, 'active', ?2, ?2) RETURNING id")
    .bind(callsign.toUpperCase(), now)
    .first<{ id: number }>();
  return row!.id;
}

/** Status, headers and body of a response, without what differs on every request. */
async function answer(res: Response) {
  const headers = Object.fromEntries([...res.headers].filter(([k]) => k !== 'x-request-id'));
  const text = await res.text();
  return { status: res.status, headers, body: text ? { ...(JSON.parse(text) as object), requestId: undefined } : null };
}

/** The response must not differ from the one an address that does not exist gives (spec 020, FR-2005). */
export async function expectUnknownAddress(res: Response, method = 'GET'): Promise<void> {
  const unknown = await new Client().request(method, '/no-such-address');
  expect(await answer(res)).toEqual(await answer(unknown));
}
