/** A stand-in for the API in the organiser pages' tests: answers by method and path, and records what was asked. */
import { vi } from 'vitest';
import type { Principal } from '@war-machines/shared';

export interface Asked {
  method: string;
  path: string;
  body: unknown;
}
export type Answer = unknown | ((asked: Asked) => unknown);

export class Refuse {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly message: string,
  ) {}
}
export const UNKNOWN = new Refuse(404, 'NOT_FOUND', 'No such API endpoint');

export const player = (callsign: string, extra: Partial<Principal> = {}): Principal => ({
  playerId: 1,
  callsign,
  aliases: [],
  status: 'active',
  sessionExpiresAt: '2027-02-01T00:00:00Z',
  ...extra,
});

export function serve(answers: Record<string, Answer>): { asked: Asked[]; answers: Record<string, Answer> } {
  const state = {
    asked: [] as Asked[],
    answers: {
      'GET /config': { clubName: 'Test Club', registrationMode: 'open' },
      'GET /version': { version: '1.0.0', build: 'test', builtAt: null },
      'GET /games/current': null,
      'GET /auth/me': { authenticated: false, principal: null },
      ...answers,
    } as Record<string, Answer>,
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const asked = {
      method: init.method ?? 'GET',
      path: String(url).replace('/api/v1', ''),
      body: init.body ? (JSON.parse(String(init.body)) as unknown) : undefined,
    };
    state.asked.push(asked);
    const key = `${asked.method} ${asked.path}`;
    const found = key in state.answers ? state.answers[key] : UNKNOWN;
    const a = found instanceof Refuse || typeof found !== 'function' ? found : (found as (x: Asked) => unknown)(asked);
    return a instanceof Refuse
      ? new Response(JSON.stringify({ error: { code: a.code, message: a.message }, requestId: 'r' }), { status: a.status })
      : new Response(JSON.stringify(a), { status: 200 });
  });
  return state;
}

export function open(path: string): void {
  window.history.replaceState(null, '', path);
}

/** This jsdom has no storage of its own. */
export function useStorage(): Map<string, string> {
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  });
  return m;
}
