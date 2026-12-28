/**
 * Club settings stored in D1 (ADR-0008). Cached per isolate for a short time to avoid a query
 * on every request. Unknown or invalid values fall back to safe defaults.
 */
import {
  PRIVACY_CONTACT_MAX,
  PRIVACY_LEGAL_BASIS_MAX,
  parseNoticeText,
  isValidClubUrl,
  isValidContactEmail,
  parseLogoDataUri,
  type ClubLogoType,
  type GameRules,
} from '@war-machines/shared';
import { DEFAULT_RULES, RulesError, validateRules } from '@war-machines/game-engine';

export interface ClubSettings {
  clubName: string;
  /** `updated_at` of the stored `club.logo` row (cache-busting version), or null if none. */
  clubLogoVersion: number | null;
  /** Club website (setting `club.url`), or null. */
  clubUrl: string | null;
  /** Show PSKReporter activity in square details (setting `activity.pskreporter`, default true). */
  activityEnabled: boolean;
  /** Offer the live heatmap from PSKReporter's MQTT feed in the browser (setting `activity.live`, default true). */
  liveActivityEnabled: boolean;
  /** Email sent to PSKReporter as `appcontact` (setting `pskreporter.contact`), or null. */
  pskReporterContact: string | null;
  registrationMode: 'open' | 'allowlist' | 'closed';
  leaderboardVisibility: 'public' | 'members';
  turnstileSiteKey: string | null;
  /** Cloudflare Web Analytics site token (setting `analytics.cloudflareToken`), or null for no analytics (ADR-0030). */
  analyticsToken: string | null;
  qsoRetentionMonths: number;
  /** Privacy page wording (settings `privacy.contact`, `privacy.legalBasis`), or null. */
  privacyContact: string | null;
  privacyLegalBasis: string | null;
  defaultRules: GameRules;
}

export const SETTING_KEYS = {
  clubName: 'club.name',
  clubLogo: 'club.logo',
  clubUrl: 'club.url',
  activityEnabled: 'activity.pskreporter',
  liveActivityEnabled: 'activity.live',
  pskReporterContact: 'pskreporter.contact',
  registrationMode: 'registration.mode',
  leaderboardVisibility: 'leaderboard.visibility',
  turnstileSiteKey: 'turnstile.siteKey',
  analyticsToken: 'analytics.cloudflareToken',
  qsoRetentionMonths: 'retention.qsoMonths',
  privacyContact: 'privacy.contact',
  privacyLegalBasis: 'privacy.legalBasis',
  defaultRules: 'game.defaultRules',
} as const;

export const DEFAULT_SETTINGS: ClubSettings = {
  clubName: 'War Machines',
  clubLogoVersion: null,
  clubUrl: null,
  activityEnabled: true,
  liveActivityEnabled: true,
  pskReporterContact: null,
  registrationMode: 'open',
  leaderboardVisibility: 'public',
  turnstileSiteKey: null,
  analyticsToken: null,
  qsoRetentionMonths: 24,
  privacyContact: null,
  privacyLegalBasis: null,
  defaultRules: DEFAULT_RULES,
};

const TTL_MS = 30_000;
let cache: { at: number; value: ClubSettings; db: D1Database } | null = null;

export function clearSettingsCache(): void {
  cache = null;
}

export async function loadSettings(db: D1Database, log?: (msg: string) => void): Promise<ClubSettings> {
  if (cache && cache.db === db && Date.now() - cache.at < TTL_MS) return cache.value;
  // The logo (tens of KB) is not loaded here, only its version; GET /club/logo reads it on demand.
  const { results } = await db
    .prepare(`SELECT key, CASE WHEN key = '${SETTING_KEYS.clubLogo}' THEN NULL ELSE value_json END AS value_json, updated_at FROM settings`)
    .all<{ key: string; value_json: string | null; updated_at: number }>();
  const raw = new Map(results.filter((r) => r.value_json !== null).map((r) => [r.key, r.value_json!]));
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
  const logoRow = results.find((r) => r.key === SETTING_KEYS.clubLogo);
  if (logoRow) s.clubLogoVersion = logoRow.updated_at;
  const url = get<string>(SETTING_KEYS.clubUrl);
  if (isValidClubUrl(url)) s.clubUrl = url;
  const activity = get<boolean>(SETTING_KEYS.activityEnabled);
  if (typeof activity === 'boolean') s.activityEnabled = activity;
  const live = get<boolean>(SETTING_KEYS.liveActivityEnabled);
  if (typeof live === 'boolean') s.liveActivityEnabled = live;
  const contact = get<string>(SETTING_KEYS.pskReporterContact);
  if (isValidContactEmail(contact)) s.pskReporterContact = contact;
  const mode = get<string>(SETTING_KEYS.registrationMode);
  if (mode === 'open' || mode === 'allowlist' || mode === 'closed') s.registrationMode = mode;
  const vis = get<string>(SETTING_KEYS.leaderboardVisibility);
  if (vis === 'public' || vis === 'members') s.leaderboardVisibility = vis;
  const site = get<string>(SETTING_KEYS.turnstileSiteKey);
  if (typeof site === 'string' && /^[0-9A-Za-z_-]{10,100}$/.test(site)) s.turnstileSiteKey = site;
  const analytics = get<string>(SETTING_KEYS.analyticsToken);
  if (typeof analytics === 'string' && /^[0-9a-f]{32}$/.test(analytics)) s.analyticsToken = analytics;
  const ret = get<number>(SETTING_KEYS.qsoRetentionMonths);
  if (Number.isInteger(ret) && ret! >= 1 && ret! <= 240) s.qsoRetentionMonths = ret!;
  s.privacyContact = parseNoticeText(get<string>(SETTING_KEYS.privacyContact), PRIVACY_CONTACT_MAX);
  s.privacyLegalBasis = parseNoticeText(get<string>(SETTING_KEYS.privacyLegalBasis), PRIVACY_LEGAL_BASIS_MAX);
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

/** The stored club logo, re-validated on read; null if none is set or the stored value is invalid. */
export async function loadClubLogo(db: D1Database, log?: (msg: string) => void): Promise<{ type: ClubLogoType; bytes: Uint8Array } | null> {
  const row = await db.prepare('SELECT value_json FROM settings WHERE key = ?1').bind(SETTING_KEYS.clubLogo).first<{ value_json: string }>();
  if (!row) return null;
  let value: unknown;
  try {
    value = JSON.parse(row.value_json);
  } catch {
    value = null;
  }
  const check = parseLogoDataUri(value);
  if (!check.ok) {
    log?.(`Invalid club.logo ignored: ${check.reason}`);
    return null;
  }
  return { type: check.type, bytes: check.bytes };
}
