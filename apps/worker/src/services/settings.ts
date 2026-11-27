/**
 * Club settings stored in D1 (ADR-0008). Cached per isolate for a short time to avoid a query
 * on every request. Unknown or invalid values fall back to safe defaults.
 */
import type { GameRules } from '@war-machines/shared';
import { DEFAULT_RULES, RulesError, validateRules } from '@war-machines/game-engine';

export interface ClubSettings {
  clubName: string;
  registrationMode: 'open' | 'allowlist' | 'closed';
  leaderboardVisibility: 'public' | 'members';
  turnstileSiteKey: string | null;
  qsoRetentionMonths: number;
  defaultRules: GameRules;
}

export const SETTING_KEYS = {
  clubName: 'club.name',
  registrationMode: 'registration.mode',
  leaderboardVisibility: 'leaderboard.visibility',
  turnstileSiteKey: 'turnstile.siteKey',
  qsoRetentionMonths: 'retention.qsoMonths',
  defaultRules: 'game.defaultRules',
} as const;

export const DEFAULT_SETTINGS: ClubSettings = {
  clubName: 'War Machines',
  registrationMode: 'open',
  leaderboardVisibility: 'public',
  turnstileSiteKey: null,
  qsoRetentionMonths: 24,
  defaultRules: DEFAULT_RULES,
};

const TTL_MS = 30_000;
let cache: { at: number; value: ClubSettings; db: D1Database } | null = null;

export function clearSettingsCache(): void {
  cache = null;
}

export async function loadSettings(db: D1Database, log?: (msg: string) => void): Promise<ClubSettings> {
  if (cache && cache.db === db && Date.now() - cache.at < TTL_MS) return cache.value;
  const { results } = await db.prepare('SELECT key, value_json FROM settings').all<{ key: string; value_json: string }>();
  const raw = new Map(results.map((r) => [r.key, r.value_json]));
  const get = <T>(key: string): T | undefined => {
    const v = raw.get(key);
    if (v === undefined) return undefined;
    try {
      return JSON.parse(v) as T;
    } catch {
      log?.(`Ignoring unparsable setting ${key}`);
      return undefined;
    }
  };
  const s: ClubSettings = { ...DEFAULT_SETTINGS };
  const name = get<string>(SETTING_KEYS.clubName);
  if (typeof name === 'string' && name.trim() && name.length <= 80) s.clubName = name.trim();
  const mode = get<string>(SETTING_KEYS.registrationMode);
  if (mode === 'open' || mode === 'allowlist' || mode === 'closed') s.registrationMode = mode;
  const vis = get<string>(SETTING_KEYS.leaderboardVisibility);
  if (vis === 'public' || vis === 'members') s.leaderboardVisibility = vis;
  const site = get<string>(SETTING_KEYS.turnstileSiteKey);
  if (typeof site === 'string' && /^[0-9A-Za-z_-]{10,100}$/.test(site)) s.turnstileSiteKey = site;
  const ret = get<number>(SETTING_KEYS.qsoRetentionMonths);
  if (Number.isInteger(ret) && ret! >= 1 && ret! <= 240) s.qsoRetentionMonths = ret!;
  const rules = get<GameRules>(SETTING_KEYS.defaultRules);
  if (rules) {
    try {
      validateRules(rules);
      s.defaultRules = rules;
    } catch (e) {
      log?.(`Invalid game.defaultRules ignored: ${e instanceof RulesError ? e.message : 'unknown error'}`);
    }
  }
  cache = { at: Date.now(), value: s, db };
  return s;
}
