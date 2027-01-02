/** A stand-in for the API in the organiser pages' tests: answers by method and path, and records what was asked. */
import { vi } from 'vitest';
import type { OrganiserAccount, Principal } from '@war-machines/shared';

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

/** M0MEM, an ordinary member an organiser may do everything to. */
export const account = (extra: Partial<OrganiserAccount> = {}): OrganiserAccount => ({
  id: 7,
  callsign: 'M0MEM',
  status: 'active',
  createdAt: '2026-11-01T10:00:00Z',
  lastSeenAt: '2027-01-01T09:30:00Z',
  contactsCounted: 38,
  organiser: false,
  noKey: false,
  deletionRequestedAt: null,
  handicap: null,
  isSelf: false,
  aliases: ['GB0MEM'],
  accessKeySince: '2026-11-01T10:00:00Z',
  recoveryCodeExpiresAt: null,
  signedInDevices: 2,
  handicapSetAt: null,
  stored: { contacts: 40, uploads: 1, finalStandings: 1, unfinishedResults: 1 },
  uploads: [{ at: '2026-12-01T10:00:00Z', received: 41, accepted: 40, duplicate: 1, rejected: 0 }],
  results: [{ gameId: '2026-11', rank: 3, operators: 11, score: 14 }],
  history: [
    { at: '2026-12-20T10:00:00Z', by: 'M0TWO', action: 'sessions.revoked', account: { id: 7, callsign: 'M0MEM' }, gameId: null, reason: 'shared computer' },
  ],
  allowed: {
    suspend: true,
    restore: false,
    signOut: true,
    handicap: true,
    recoveryCode: true,
    delete: true,
    makeOrganiser: true,
    removeOrganiser: false,
  },
  handicapRemovalReveals: false,
  ...extra,
});
/** What an organiser may do to an account that is theirs, deleted or an organiser's. */
export const NOTHING_ALLOWED: OrganiserAccount['allowed'] = {
  suspend: false,
  restore: false,
  signOut: false,
  handicap: false,
  recoveryCode: false,
  delete: false,
  makeOrganiser: false,
  removeOrganiser: false,
};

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
