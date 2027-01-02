/**
 * npm run admin -- <group> <command> [args] [--env local|remote] [--yes] [--confirm <value>] [--json]
 *
 * Organiser tooling over D1 via Wrangler (feature 007). Game creation, finalisation and
 * scoring mirror the Worker exactly (apps/worker/src/services/games.ts, results.ts) using the
 * same pure engine. Every mutating command writes an `audit_log` row with actor `organiser`.
 * See docs/OPERATIONS.md for the runbook.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { basename, join } from 'node:path';
import type { GameRules, QsoInput } from '@war-machines/shared';
import {
  AUDIT_RETENTION_DAYS,
  PRIVACY_CONTACT_MAX,
  PRIVACY_LEGAL_BASIS_MAX,
  SECONDS_PER_DAY,
  addMonths,
  isMonthId,
  monthIdOf,
  monthWindow,
  parseNoticeText,
  normalizeCallsign,
  isValidBaseCallsign,
  randomHex,
  checkLogoBytes,
  logoDataUri,
  parseLogoDataUri,
  describeModes,
  expandModeChoice,
  LEGACY_MODES,
  parseModeChoice,
  ModeChoiceError,
  describeBands,
  normalizeBand,
  isValidClubUrl,
  isValidContactEmail,
  isModeAllowed,
  isBandAllowed,
  isGameId,
  parseGameId,
  replacementId,
  gameDisplayName,
  MAX_GAMES_PER_MONTH,
} from '@war-machines/shared';
import {
  DEFAULT_RULES,
  ENGINE_VERSION,
  FLEET_PRESETS,
  FleetPlacementError,
  RULES_VERSION,
  RulesError,
  computeFleetCommitment,
  computeGameResults,
  computePlayerResult,
  generateFleet,
  isMonthWide,
  certificateRecord,
  parseShotRecord,
  prepareQsos,
  rankResults,
  rulesHash,
  shotRecord,
  summariseMonth,
  validateRules,
  type EngineQso,
  type FleetMachine,
  type PlayerResult,
} from '@war-machines/game-engine';
import {
  deleteAccount,
  issueRecoveryCode,
  restoreAccount,
  setFogHandicap,
  signOutEverywhere,
  storedCounts,
  suspendAccount,
  type ChangeOptions,
  type Refusal,
} from '../apps/worker/src/accounts/actions.js';
import { grantOrganiser, listOrganisers, removeOrganiser } from '../apps/worker/src/accounts/organisers.js';
import { parseArgs, type ParsedArgs } from './lib/args.js';
import {
  CliError,
  EXIT,
  confirmTyped,
  confirmYes,
  describeError,
  iso,
  isMain,
  nowSeconds,
  refuse,
  resolveTarget,
  table,
  targetLine,
  usage,
  type TargetInfo,
} from './lib/cli.js';
import { sql, type D1, type Statement } from './lib/d1.js';
import { loadHistorical } from './lib/qso-sources.js';

export const ACTOR = 'organiser';

// ---------------------------------------------------------------------------------------------
// Context and helpers

export interface Ctx {
  db: D1;
  args: ParsedArgs;
  target: TargetInfo;
  json: boolean;
  now: number;
  /** Human-readable output (suppressed with --json). */
  print: (text?: string) => void;
  warn: (text: string) => void;
  /** Exit code override (e.g. 1 when verification found differences). */
  exitCode: number;
}

export interface GameRow {
  id: string;
  starts_at: number;
  ends_at: number;
  submission_closes_at: number;
  rules_json: string;
  rules_hash: string;
  engine_version: string;
  fleet_seed: string;
  fleet_commitment: string;
  created_at: number;
  created_by: string;
  finalised_at: number | null;
  fleet_revealed: number;
  /** The game this one replaced (spec 015), or null. */
  replaces_game_id?: string | null;
}

interface PlayerRow {
  id: number;
  callsign: string;
  display_name: string | null;
  status: 'active' | 'suspended' | 'deleted';
  deletion_requested_at: number | null;
  created_at: number;
  updated_at: number;
  /** Spec 018: 'fog' or 'thick', or null for none. */
  fog_handicap: 'fog' | 'thick' | null;
  fog_handicap_set_at: number | null;
}

/** An audit entry written only while `guard` holds (for guarded batches such as `game replace`). */
export function auditIf(now: number, action: string, subject: string | null, details: Record<string, unknown>, guard: Statement): Statement {
  return sql`INSERT INTO audit_log (at, actor, action, subject, details_json) SELECT ${now}, ${ACTOR}, ${action}, ${subject}, ${JSON.stringify(details)} WHERE ${guard}`;
}

export function audit(now: number, action: string, subject: string | null, details: Record<string, unknown> = {}): Statement {
  return sql`INSERT INTO audit_log (at, actor, action, subject, details_json) VALUES (${now}, ${ACTOR}, ${action}, ${subject}, ${JSON.stringify(details)})`;
}

/** Normalises and validates a base callsign argument (exit 2 when invalid). */
export function parseCallsignArg(input: string | undefined, label = 'callsign'): string {
  if (!input) usage(`Missing ${label}.`);
  const call = normalizeCallsign(input);
  if (!isValidBaseCallsign(call))
    throw new CliError('INVALID_CALLSIGN', `"${input}" is not a valid base callsign (no prefixes/suffixes such as /P).`, EXIT.USAGE);
  return call;
}

/** Validates a YYYY-MM game id (exit 2 when invalid). */
/** Parses `all` or a comma-separated list of modes (e.g. `FT8,FT4,SSB`) for `game set-modes`. */
/** Parses `all` or a comma-separated list of bands (e.g. `20m` or `40m,80m`) for `game prepare --bands`. */
export function parseBandsArg(input: string | undefined): 'all' | string[] {
  if (!input) usage('Missing bands: "all" or a comma-separated list such as 20m,40m.');
  if (input.trim().toLowerCase() === 'all') return 'all';
  const raw = input
    .split(',')
    .map((b) => b.trim())
    .filter(Boolean);
  const bands = [...new Set(raw.map((b) => normalizeBand(b)))];
  if (!raw.length || bands.some((b) => b === null))
    throw new CliError('INVALID_BANDS', `Invalid band list "${input}"; use "all" or ADIF bands such as 20m,40m,2m,70cm.`, EXIT.USAGE);
  return bands as string[];
}

export function parseModesArg(input: string | undefined): 'all' | string[] {
  if (!input) usage('Missing modes: "all" or a comma-separated list such as FT8,FT4,SSB or phone,FT8.');
  try {
    return parseModeChoice(input);
  } catch (e) {
    if (e instanceof ModeChoiceError) throw new CliError('INVALID_MODES', e.message, EXIT.USAGE);
    throw e;
  }
}

/** Whether `after` counts a mode that `before` did not, so players should upload again (spec 019). */
export function widensModes(before: 'all' | readonly string[], after: 'all' | readonly string[]): boolean {
  if (before === 'all') return false;
  if (after === 'all') return true;
  return after.some((m) => !before.includes(m));
}

/**
 * The rules fields for a parsed modes choice (spec 019): "all", a named list as before, or a choice
 * with groups expanded into `modes` and kept in `modeChoice`. Applied to `base`, any old
 * `modeChoice` is dropped when the new choice has none.
 */
export function withModes(base: GameRules, choice: 'all' | string[]): GameRules {
  const { modeChoice: _old, ...rest } = base;
  return { ...rest, ...(choice === 'all' ? { modes: 'all' as const } : expandModeChoice(choice)) };
}

/** Parses yes/no for `game require-locator`. */
export function parseYesNoArg(input: string | undefined): boolean {
  const v = (input ?? '').trim().toLowerCase();
  if (v === 'yes' || v === 'true' || v === 'on') return true;
  if (v === 'no' || v === 'false' || v === 'off') return false;
  return usage('Expected yes or no.');
}

/** A game id: a month's first game (YYYY-MM) or a replacement (YYYY-MMb .. YYYY-MMi, spec 015). */
export function parseGameIdArg(input: string | undefined): string {
  if (!input) usage('Missing game id (YYYY-MM).');
  if (!isGameId(input) || !/^\d{4}-(0[1-9]|1[0-2])[b-i]?$/.test(input))
    throw new CliError('INVALID_GAME_ID', `"${input}" is not a valid game id (YYYY-MM, or YYYY-MMb for a replacement game).`, EXIT.USAGE);
  return input;
}

/** A month id (YYYY-MM): `game prepare` creates a month's first game only. */
export function parseMonthIdArg(input: string | undefined): string {
  if (!input) usage('Missing month (YYYY-MM).');
  if (!isMonthId(input) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input))
    throw new CliError('INVALID_GAME_ID', `"${input}" is not a valid month (YYYY-MM).`, EXIT.USAGE);
  return input;
}

function note(ctx: Ctx): Record<string, unknown> {
  const n = ctx.args.flags.note;
  if (typeof n !== 'string') return {};
  if (n.length > 200) usage('--note must be at most 200 characters.');
  return { note: n };
}

/** An account change made from the command line, for the rules shared with the site (spec 020). */
function change(ctx: Ctx): ChangeOptions {
  return { now: ctx.now, actor: { kind: 'cli' }, reason: note(ctx).note as string | undefined };
}

/** The command line's wording for a change the shared account rules refuse. */
function refuseChange(reason: Refusal, call: string): never {
  if (reason === 'deleted') refuse('PLAYER_DELETED', `${call} has been deleted.`);
  if (reason === 'not_active') refuse('PLAYER_SUSPENDED', `${call} is suspended; reinstate them first.`);
  if (reason === 'not_found' || reason === 'not_registered') refuse('PLAYER_NOT_FOUND', `No player with callsign ${call}.`);
  if (reason === 'no_key') refuse('PLAYER_HAS_NO_KEY', `${call} has no access key yet. They must register, or redeem a recovery code, first.`);
  if (reason === 'already_organiser') refuse('ALREADY_ORGANISER', `${call} is already an organiser.`);
  if (reason === 'not_organiser') refuse('NOT_ORGANISER', `${call} is not an organiser.`);
  return refuse('PLAYER_CHANGED', `${call} could not be changed (${reason}).`);
}

function intFlag(ctx: Ctx, key: string, fallback: number, min: number, max: number): number {
  const v = ctx.args.flags[key];
  if (v === undefined) return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) usage(`--${key} must be an integer ${min}–${max}.`);
  return n;
}

async function findPlayer(ctx: Ctx, call: string): Promise<PlayerRow> {
  const p = await ctx.db.first<PlayerRow>(sql`SELECT * FROM players WHERE callsign = ${call}`);
  if (!p) refuse('PLAYER_NOT_FOUND', `No player with callsign ${call}.`);
  return p;
}

async function getGame(ctx: Ctx, id: string): Promise<GameRow | null> {
  return ctx.db.first<GameRow>(sql`SELECT * FROM games WHERE id = ${id}`);
}

async function requireGame(ctx: Ctx, id: string): Promise<GameRow> {
  const g = await getGame(ctx, id);
  if (!g) refuse('GAME_NOT_FOUND', `Game ${id} does not exist. Create it with: npm run admin -- game prepare ${id}`);
  return g;
}

export function gameState(g: Pick<GameRow, 'starts_at' | 'ends_at' | 'finalised_at'>, now: number): 'scheduled' | 'active' | 'closed' | 'completed' {
  if (g.finalised_at !== null) return 'completed';
  if (now < g.starts_at) return 'scheduled';
  if (now < g.ends_at) return 'active';
  return 'closed';
}

const fleetSql = (gameId: string) => sql`SELECT ordinal, type, name, length, cells_json FROM machines WHERE game_id = ${gameId} ORDER BY ordinal`;

function fleetFromRows(rows: Record<string, unknown>[]): FleetMachine[] {
  return rows.map((m) => ({
    ordinal: m.ordinal as number,
    type: m.type as string,
    name: m.name as string,
    length: m.length as number,
    cells: JSON.parse(m.cells_json as string) as number[],
  }));
}

async function loadFleet(ctx: Ctx, gameId: string): Promise<FleetMachine[]> {
  return fleetFromRows(await ctx.db.query(fleetSql(gameId)));
}

const qsosSql = (gameId: string, playerId?: number) =>
  playerId === undefined
    ? sql`SELECT id, player_id, fingerprint, worked_callsign, qso_at, band, mode, locator, received_at FROM qsos WHERE game_id = ${gameId} ORDER BY player_id, id`
    : sql`SELECT id, player_id, fingerprint, worked_callsign, qso_at, band, mode, locator, received_at FROM qsos WHERE game_id = ${gameId} AND player_id = ${playerId} ORDER BY id`;

function groupQsos(rows: Record<string, unknown>[]): Map<number, EngineQso[]> {
  const by = new Map<number, EngineQso[]>();
  for (const r of rows) {
    const pid = r.player_id as number;
    let list = by.get(pid);
    if (!list) by.set(pid, (list = []));
    list.push({
      fingerprint: r.fingerprint as string,
      workedCallsign: r.worked_callsign as string,
      qsoAt: r.qso_at as number,
      band: r.band as string,
      mode: r.mode as string,
      locator: (r.locator as string | null) ?? null,
      receivedAt: (r.received_at as number | null) ?? null,
    });
  }
  return by;
}

function compute(g: GameRow, rules: GameRules, fleet: FleetMachine[], qsos: EngineQso[]): PlayerResult {
  return computePlayerResult({ qsos, rules, fleet, window: { start: g.starts_at, end: g.ends_at } });
}

/** Board ids with a region file in config/regions. */
export function listRegions(dir = join('config', 'regions')): string[] {
  return existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.slice(0, -5))
        .sort()
    : [];
}

/**
 * A board for `game prepare --region`: config/regions/<id>.json and its newest eligibility mask
 * (config/masks/<id>-land<NN>-v<version>.json, highest version). Both are made by
 * `npm run mask:generate -- --region <id>`; the map layer by `npm run geo:build -- --region <id>`.
 */
export function loadBoard(regionId: string, configDir = 'config'): { region: GameRules['region']; mask: GameRules['mask'] } {
  const regionFile = join(configDir, 'regions', `${regionId}.json`);
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(regionId) || !existsSync(regionFile))
    throw new CliError('INVALID_RULES', `Unknown board "${regionId}"; available: ${listRegions(join(configDir, 'regions')).join(', ')}`, EXIT.USAGE);
  const masks = readdirSync(join(configDir, 'masks'))
    .map((f) => new RegExp(`^${regionId}-land\\d+-v(\\d+)\\.json$`).exec(f))
    .filter((m): m is RegExpExecArray => m !== null)
    .sort((a, b) => Number(b[1]) - Number(a[1]));
  if (!masks.length) throw new CliError('INVALID_RULES', `Board "${regionId}" has no mask yet: run npm run mask:generate -- --region ${regionId}`, EXIT.USAGE);
  return {
    region: JSON.parse(readFileSync(regionFile, 'utf8')) as GameRules['region'],
    mask: JSON.parse(readFileSync(join(configDir, 'masks', masks[0]![0]), 'utf8')) as GameRules['mask'],
  };
}

/** How `game prepare` describes a month's special rules, e.g. " in team mode, armour 2 (hits per machine square)". */
export function describeSpecialRules(rules: GameRules): string {
  const parts: string[] = [];
  if (rules.hitMode === 'shared') parts.push('in shared-hits (first come, first served) mode');
  if (rules.hitMode === 'team') parts.push('in team mode');
  if ((rules.armour ?? 1) > 1) parts.push(`armour ${rules.armour} (hits per machine square)`);
  if (rules.hideFleet) parts.push('fleet hidden until finalised');
  if (rules.fog === 'fog') parts.push('in fog (map and deployable squares hidden until finalised)');
  if (rules.fog === 'thick') parts.push('in thick fog (map, deployable squares and all results hidden until finalised)');
  if (rules.uploadWithinHours !== undefined) parts.push(`contacts must be uploaded within ${rules.uploadWithinHours} h`);
  return parts.length ? ' ' + parts.join(', ') : '';
}

type Flags = ParsedArgs['flags'];

/**
 * A game's rules from `base` changed by the flags `game prepare` and `game replace` take (spec 015):
 * --hit-mode, --armour, --hide-fleet, --fog [thick], --upload-within, --region, --fleet, --modes, --bands.
 * Anything not given is kept from `base`. Validated with the engine; problems are INVALID_RULES (exit 2).
 */
export function rulesFromFlags(flags: Flags, base: GameRules, id: string): GameRules {
  const hitMode = flags['hit-mode'];
  if (hitMode !== undefined && hitMode !== 'shared' && hitMode !== 'individual' && hitMode !== 'team')
    throw new CliError('INVALID_RULES', '--hit-mode must be "individual", "shared" or "team"', EXIT.USAGE);
  const armourFlag = flags.armour;
  const armour = typeof armourFlag === 'string' ? Number(armourFlag) : undefined;
  if (armourFlag !== undefined && !Number.isInteger(armour))
    throw new CliError('INVALID_RULES', '--armour must be a whole number from 1 to 5, e.g. --armour 2', EXIT.USAGE);
  const hideFleetFlag = flags['hide-fleet'];
  if (typeof hideFleetFlag === 'string')
    throw new CliError('INVALID_RULES', `--hide-fleet takes no value; put the game first, e.g. game prepare ${id} --hide-fleet`, EXIT.USAGE);
  // --fog: the map and mask are hidden until the month is final; --fog thick: all results too (spec 017).
  const fogFlag = flags.fog;
  if (fogFlag !== undefined && fogFlag !== true && fogFlag !== 'thick')
    throw new CliError('INVALID_RULES', `--fog takes no value or "thick"; put the game first, e.g. game prepare ${id} --fog`, EXIT.USAGE);
  const fog = fogFlag === true ? 'fog' : fogFlag === 'thick' ? 'thick' : undefined;
  // --upload-within N: contacts count only if uploaded within N hours of the QSO (ADR-0022).
  const uploadFlag = flags['upload-within'];
  const uploadWithinHours = typeof uploadFlag === 'string' ? Number(uploadFlag) : undefined;
  if (uploadFlag !== undefined && !Number.isInteger(uploadWithinHours))
    throw new CliError('INVALID_RULES', '--upload-within must be a whole number of hours, e.g. --upload-within 24', EXIT.USAGE);
  // --region <id>: play on another board (config/regions + its newest mask).
  const regionFlag = flags.region;
  if (regionFlag === true) throw new CliError('INVALID_RULES', `--region needs a board id, one of: ${listRegions().join(', ')}`, EXIT.USAGE);
  const board = typeof regionFlag === 'string' ? loadBoard(regionFlag) : null;
  // --fleet <preset>: e.g. light-12 for a month where fewer squares are reachable.
  const fleetFlag = flags.fleet;
  const fleet = typeof fleetFlag === 'string' ? FLEET_PRESETS[fleetFlag] : undefined;
  if (fleetFlag !== undefined && !fleet) throw new CliError('INVALID_RULES', `--fleet must be one of: ${Object.keys(FLEET_PRESETS).join(', ')}`, EXIT.USAGE);
  // --modes / --bands: e.g. --bands 20m or --modes CW (same values as set-modes).
  const modesFlag = flags.modes;
  const bandsFlag = flags.bands;
  const rules: GameRules = {
    ...(typeof modesFlag === 'string' ? withModes(base, parseModesArg(modesFlag)) : base),
    ...(board ? { region: board.region, mask: board.mask } : {}),
    ...(fleet ? { fleet } : {}),
    ...(hitMode ? { hitMode } : {}),
    ...(armour !== undefined ? { armour } : {}),
    ...(hideFleetFlag === true ? { hideFleet: true } : {}),
    ...(fog ? { fog } : {}),
    ...(uploadWithinHours !== undefined ? { uploadWithinHours } : {}),
    ...(typeof bandsFlag === 'string' ? { bands: parseBandsArg(bandsFlag) } : {}),
  };
  try {
    validateRules(rules);
  } catch (e) {
    throw new CliError('INVALID_RULES', e instanceof RulesError ? e.message : 'invalid rules', EXIT.USAGE);
  }
  return rules;
}

/**
 * Results for the given players exactly as the Worker computes them: each player on their own, or in
 * a shared-hits (ADR-0016) or team (ADR-0021) month the whole month across active players, with anyone else (e.g.
 * suspended) scored against those claims.
 */
async function computeMonth(
  ctx: Ctx,
  g: GameRow,
  rules: GameRules,
  fleet: FleetMachine[],
  qsos: Map<number, EngineQso[]>,
  ids: Iterable<number>,
): Promise<Map<number, PlayerResult>> {
  const all = [...new Set([...ids, ...qsos.keys()])];
  const out = new Map<number, PlayerResult>();
  if (!isMonthWide(rules)) {
    for (const pid of all) out.set(pid, compute(g, rules, fleet, qsos.get(pid) ?? []));
    return out;
  }
  const active = all.length
    ? new Set((await ctx.db.query<{ id: number }>(sql`SELECT id FROM players WHERE status = 'active' AND id IN (${all.map(Number)})`)).map((r) => r.id))
    : new Set<number>();
  const window = { start: g.starts_at, end: g.ends_at };
  const month = computeGameResults({
    players: all.filter((pid) => active.has(pid)).map((playerId) => ({ playerId, qsos: qsos.get(playerId) ?? [] })),
    rules,
    fleet,
    window,
  });
  for (const pid of all)
    out.set(pid, month.results.get(pid) ?? computePlayerResult({ qsos: qsos.get(pid) ?? [], rules, fleet, window }, { playerId: pid, hits: month.shared! }));
  return out;
}

/** Mirrors results.ts `upsertResultStatement` (without the concurrency basis guard). */
export function upsertResultSql(gameId: string, playerId: number, r: PlayerResult, now: number, guard: Statement = sql`1`): Statement {
  // SELECT ... WHERE (not VALUES) so a caller can make the whole write conditional (`game replace`).
  return sql`INSERT INTO game_results (game_id, player_id, eligible_qsos, consumed_qsos, on_board_contacts, unique_shots, duplicate_square_contacts,
       missing_locator, out_of_board, hits, machines_destroyed, score, qsos_to_final_score, last_scoring_at, achievements_json, recalculated_at, shots_json)
     SELECT ${gameId}, ${playerId}, ${r.eligibleQsos}, ${r.consumedQsos}, ${r.onBoardContacts}, ${r.uniqueShots}, ${r.duplicateSquareContacts},
       ${r.missingLocator}, ${r.outOfBoard}, ${r.hits}, ${r.machinesDestroyed}, ${r.score}, ${r.qsosToFinalScore}, ${r.lastScoringAt}, ${JSON.stringify(r.achievements)}, ${now}, ${JSON.stringify(shotRecord(r))}
      WHERE ${guard}
     ON CONFLICT (game_id, player_id) DO UPDATE SET
       eligible_qsos = excluded.eligible_qsos, consumed_qsos = excluded.consumed_qsos, on_board_contacts = excluded.on_board_contacts,
       unique_shots = excluded.unique_shots, duplicate_square_contacts = excluded.duplicate_square_contacts,
       missing_locator = excluded.missing_locator, out_of_board = excluded.out_of_board, hits = excluded.hits,
       machines_destroyed = excluded.machines_destroyed, score = excluded.score, qsos_to_final_score = excluded.qsos_to_final_score,
       last_scoring_at = excluded.last_scoring_at, achievements_json = excluded.achievements_json, recalculated_at = excluded.recalculated_at,
       shots_json = excluded.shots_json
     WHERE (SELECT finalised_at FROM games WHERE id = ${gameId}) IS NULL`;
}

// ---------------------------------------------------------------------------------------------
// Settings (mirrors apps/worker/src/services/settings.ts)

export const SETTING_KEYS = [
  'club.name',
  'club.logo',
  'club.url',
  'activity.pskreporter',
  'activity.live',
  'pskreporter.contact',
  'registration.mode',
  'leaderboard.visibility',
  'turnstile.siteKey',
  'analytics.cloudflareToken',
  'retention.qsoMonths',
  'privacy.contact',
  'privacy.legalBasis',
  'game.defaultRules',
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

/** Validates a setting value; throws CliError(INVALID_SETTING). Returns the value to store. */
export function validateSetting(key: string, value: unknown): unknown {
  const bad = (msg: string): never => {
    throw new CliError('INVALID_SETTING', `${key}: ${msg}`, EXIT.USAGE);
  };
  switch (key) {
    case 'club.name':
      if (typeof value !== 'string' || !value.trim() || value.trim().length > 80) bad('must be a non-empty string of at most 80 characters');
      return (value as string).trim();
    case 'activity.pskreporter':
    case 'activity.live':
      if (typeof value !== 'boolean') bad('must be true or false');
      return value;
    case 'pskreporter.contact':
      if (!isValidContactEmail(value)) bad('must be an email address of at most 100 characters (sent to PSKReporter as appcontact)');
      return value;
    case 'club.url':
      if (!isValidClubUrl(value)) bad('must be an http(s) web address of at most 200 characters, e.g. "https://www.example.org"');
      return value;
    case 'club.logo': {
      const check = parseLogoDataUri(value);
      if (!check.ok) bad(`${check.reason}; use "settings set-logo <file>" to upload an image`);
      return value;
    }
    case 'registration.mode':
      if (value !== 'open' && value !== 'allowlist' && value !== 'closed') bad('must be "open", "allowlist" or "closed"');
      return value;
    case 'leaderboard.visibility':
      if (value !== 'public' && value !== 'members') bad('must be "public" or "members"');
      return value;
    case 'turnstile.siteKey':
      if (typeof value !== 'string' || !/^[0-9A-Za-z_-]{10,100}$/.test(value)) bad('must be a Turnstile site key (10–100 of A-Z a-z 0-9 _ -)');
      return value;
    case 'analytics.cloudflareToken':
      if (value === null) return value; // off
      if (typeof value !== 'string' || !/^[0-9a-f]{32}$/.test(value))
        bad('must be a Cloudflare Web Analytics site token (32 characters 0-9 a-f), or null for off');
      return value;
    case 'privacy.contact':
    case 'privacy.legalBasis': {
      if (value === null) return value; // not shown
      const max = key === 'privacy.contact' ? PRIVACY_CONTACT_MAX : PRIVACY_LEGAL_BASIS_MAX;
      return parseNoticeText(value, max) ?? bad(`must be one paragraph of plain text, at most ${max} characters, or null for none`);
    }
    case 'retention.qsoMonths':
      if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 240) bad('must be an integer 1–240');
      return value;
    case 'game.defaultRules': {
      let rules = value as GameRules;
      // Spec 019: a group choice is expanded here (and again whenever a month is created from it).
      if (rules && typeof rules === 'object' && rules.modeChoice !== undefined) {
        if (!Array.isArray(rules.modeChoice) || rules.modeChoice.some((c) => typeof c !== 'string')) bad('modeChoice must be a list of groups and modes');
        let choice: 'all' | string[];
        try {
          choice = parseModeChoice(rules.modeChoice.join(','));
        } catch (e) {
          if (e instanceof ModeChoiceError) return bad(e.message);
          throw e;
        }
        if (choice === 'all') bad('modeChoice cannot be "all"; set "modes": "all" instead');
        rules = withModes(rules, choice);
      }
      try {
        validateRules(rules);
      } catch (e) {
        bad(e instanceof RulesError ? e.message : 'invalid rules object');
      }
      // The fleet must actually be placeable on the masked board (several seeds tried).
      for (let i = 0; i < 5; i++) {
        try {
          generateFleet(randomHex(16), rules);
        } catch (e) {
          if (e instanceof FleetPlacementError) throw new CliError('FLEET_PLACEMENT_IMPOSSIBLE', `game.defaultRules: ${e.message}`, EXIT.REFUSED);
          throw e;
        }
      }
      return rules;
    }
    default:
      return bad(`unknown setting key; known keys: ${SETTING_KEYS.join(', ')}`);
  }
}

/** Parses a CLI setting value: JSON if it parses, else a plain string; `@file.json` reads a file. */
export function parseSettingValue(raw: string): unknown {
  const text = raw.startsWith('@') ? readFileSync(raw.slice(1), 'utf8') : raw;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function readSettings(ctx: Ctx): Promise<Map<string, unknown>> {
  const rows = await ctx.db.query<{ key: string; value_json: string }>('SELECT key, value_json FROM settings ORDER BY key');
  const m = new Map<string, unknown>();
  for (const r of rows) {
    try {
      m.set(r.key, JSON.parse(r.value_json));
    } catch {
      m.set(r.key, r.value_json);
    }
  }
  return m;
}

/** Effective default rules exactly as the Worker would load them. */
async function effectiveDefaultRules(ctx: Ctx): Promise<GameRules> {
  const v = (await readSettings(ctx)).get('game.defaultRules') as GameRules | undefined;
  if (v) {
    try {
      validateRules(v);
      return v;
    } catch {
      ctx.warn('Stored game.defaultRules is invalid and is ignored (the Worker does the same); using engine defaults.');
    }
  }
  return DEFAULT_RULES;
}

async function effectiveRetentionMonths(ctx: Ctx): Promise<number> {
  const v = (await readSettings(ctx)).get('retention.qsoMonths');
  return Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 240 ? (v as number) : 24;
}

function setSettingSql(key: string, value: unknown, now: number): Statement {
  return sql`INSERT INTO settings (key, value_json, updated_at) VALUES (${key}, ${JSON.stringify(value)}, ${now})
             ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`;
}

/** Large values are summarised (never copied in full) in audit entries and output. */
function summariseSetting(key: string, value: unknown): unknown {
  if (value === undefined) return undefined;
  if (key === 'game.defaultRules') return '(rules object)';
  if (key === 'club.logo') {
    const c = parseLogoDataUri(value);
    return c.ok ? `(${c.type}, ${c.bytes.length} bytes)` : '(invalid image)';
  }
  return value;
}

async function setSetting(ctx: Ctx, key: string, value: unknown): Promise<unknown> {
  const stored = validateSetting(key, value);
  const previous = (await readSettings(ctx)).get(key);
  await ctx.db.exec([
    setSettingSql(key, stored, ctx.now),
    audit(ctx.now, 'settings.changed', key, {
      previous: key === 'game.defaultRules' ? undefined : summariseSetting(key, previous),
      value: key === 'game.defaultRules' ? undefined : summariseSetting(key, stored),
      ...note(ctx),
    }),
  ]);
  if (key === 'game.defaultRules') ctx.warn('Rule changes affect only games created from now on; existing games keep their immutable rules snapshot.');
  ctx.print(`✔ ${key} = ${JSON.stringify(summariseSetting(key, stored)).slice(0, 200)}  (the Worker picks this up within ~30 s)`);
  return { key, value: summariseSetting(key, stored), previous: summariseSetting(key, previous) };
}

/** `settings set-logo <file>`: validates a PNG/JPEG/WebP file and stores it as club.logo. */
async function setLogo(ctx: Ctx, file: string | undefined): Promise<unknown> {
  if (!file) return usage('settings set-logo <file.png|.jpg|.webp>');
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(file));
  } catch {
    throw new CliError('INVALID_SETTING', `club.logo: cannot read ${file}`, EXIT.USAGE);
  }
  const check = checkLogoBytes(bytes);
  if (!check.ok) throw new CliError('INVALID_SETTING', `club.logo: ${file} ${check.reason}`, EXIT.USAGE);
  return setSetting(ctx, 'club.logo', logoDataUri(check.type, check.bytes));
}

/** `settings clear-logo`: removes club.logo (the top bar shows the club name again). */
async function clearLogo(ctx: Ctx): Promise<unknown> {
  const previous = (await readSettings(ctx)).get('club.logo');
  if (previous === undefined) {
    ctx.print('club.logo is not set; nothing to clear.');
    return { cleared: false };
  }
  await ctx.db.exec([
    sql`DELETE FROM settings WHERE key = 'club.logo'`,
    audit(ctx.now, 'settings.changed', 'club.logo', { previous: summariseSetting('club.logo', previous), value: null, ...note(ctx) }),
  ]);
  ctx.print('✔ club.logo cleared (the Worker picks this up within ~30 s)');
  return { cleared: true };
}

// ---------------------------------------------------------------------------------------------
// Commands: status, players, aliases, allowlist, settings, recovery, sessions

async function cmdStatus(ctx: Ctx): Promise<unknown> {
  const [playerRows, gameRows, countRows, settingRows] = await ctx.db.queryMany([
    'SELECT status, COUNT(*) AS n FROM players GROUP BY status',
    'SELECT id, starts_at, ends_at, submission_closes_at, finalised_at FROM games ORDER BY id',
    sql`SELECT (SELECT COUNT(*) FROM qsos) AS qsos,
               (SELECT COUNT(*) FROM sessions WHERE revoked_at IS NULL AND expires_at > ${ctx.now}) AS sessions,
               (SELECT COUNT(*) FROM players WHERE deletion_requested_at IS NOT NULL AND status <> 'deleted') AS pending,
               (SELECT COUNT(*) FROM registration_allowlist) AS allowlist`,
    'SELECT key, value_json FROM settings',
  ]);
  const players = playerRows as { status: string; n: number }[];
  const games = gameRows as unknown as GameRow[];
  const counts = (countRows![0] ?? null) as { qsos: number; sessions: number; pending: number; allowlist: number } | null;
  const settings = new Map<string, unknown>();
  for (const r of settingRows as { key: string; value_json: string }[]) {
    try {
      settings.set(r.key, JSON.parse(r.value_json));
    } catch {
      settings.set(r.key, r.value_json);
    }
  }
  const byStatus = { active: 0, suspended: 0, deleted: 0 } as Record<string, number>;
  for (const r of players) byStatus[r.status] = r.n;
  const byState = { scheduled: 0, active: 0, closed: 0, completed: 0 } as Record<string, number>;
  for (const g of games) byState[gameState(g, ctx.now)]! += 1;
  // The game whose window holds now (spec 015: may be a replacement), else the month's first game.
  const current = games.find((g) => g.finalised_at === null && g.starts_at <= ctx.now && ctx.now < g.ends_at) ?? games.find((g) => g.id === monthIdOf(ctx.now));
  const data = {
    players: byStatus,
    games: { ...byState, list: games.map((g) => ({ id: g.id, state: gameState(g, ctx.now) })) },
    currentGame: current ? { id: current.id, state: gameState(current, ctx.now), submissionClosesAt: iso(current.submission_closes_at) } : null,
    qsos: counts?.qsos ?? 0,
    activeSessions: counts?.sessions ?? 0,
    pendingDeletionRequests: counts?.pending ?? 0,
    allowlistEntries: counts?.allowlist ?? 0,
    registrationMode: (settings.get('registration.mode') as string) ?? 'open (default)',
    leaderboardVisibility: (settings.get('leaderboard.visibility') as string) ?? 'public (default)',
  };
  ctx.print(`Players:   active ${byStatus.active}, suspended ${byStatus.suspended}, deleted ${byStatus.deleted}`);
  ctx.print(`Games:     scheduled ${byState.scheduled}, active ${byState.active}, closed ${byState.closed}, completed ${byState.completed}`);
  for (const g of data.games.list) ctx.print(`           ${g.id}  ${g.state}`);
  ctx.print(
    `Current:   ${data.currentGame ? `${data.currentGame.id} (${data.currentGame.state}, submissions close ${data.currentGame.submissionClosesAt})` : `${monthIdOf(ctx.now)} not created yet (the Worker creates it on first use/cron)`}`,
  );
  ctx.print(`QSOs:      ${data.qsos}`);
  ctx.print(`Sessions:  ${data.activeSessions} active`);
  ctx.print(`Deletion requests pending: ${data.pendingDeletionRequests}`);
  ctx.print(`Registration mode: ${data.registrationMode} (allowlist entries: ${data.allowlistEntries})`);
  ctx.print(`Leaderboard visibility: ${data.leaderboardVisibility}`);
  return data;
}

async function cmdPlayer(ctx: Ctx, sub: string | undefined, rest: string[]): Promise<unknown> {
  switch (sub) {
    case 'list': {
      const status = ctx.args.flags.status;
      if (status !== undefined && status !== 'active' && status !== 'suspended' && status !== 'deleted') usage('--status must be active, suspended or deleted');
      const search = typeof ctx.args.flags.search === 'string' ? `%${normalizeCallsign(ctx.args.flags.search)}%` : '%';
      const limit = intFlag(ctx, 'limit', 200, 1, 5000);
      // Spec 018: only the players with a fog handicap, with its strength and when it was set.
      const handicapped = ctx.args.flags.handicapped === true ? 1 : 0;
      const organisers = ctx.args.flags.organisers === true ? 1 : 0; // spec 020
      const rows = await ctx.db.query(
        sql`SELECT p.id, p.callsign, p.status, p.created_at, p.deletion_requested_at, p.fog_handicap, p.fog_handicap_set_at,
                   (SELECT COUNT(*) FROM qsos q WHERE q.player_id = p.id) AS qsos,
                   (SELECT MAX(last_seen_at) FROM sessions s WHERE s.player_id = p.id) AS last_seen_at,
                   (SELECT group_concat(a.callsign, ',') FROM player_aliases a WHERE a.player_id = p.id AND a.status = 'approved') AS aliases
              FROM players p
             WHERE (${status ?? null} IS NULL OR p.status = ${status ?? null}) AND p.callsign LIKE ${search}
               AND (${handicapped} = 0 OR p.fog_handicap IS NOT NULL)
               AND (${organisers} = 0 OR EXISTS (SELECT 1 FROM organisers o WHERE o.player_id = p.id))
             ORDER BY p.callsign LIMIT ${limit}`,
      );
      ctx.print(
        table(
          rows.map((r) => ({
            ...r,
            created_at: iso(r.created_at as number),
            last_seen_at: iso(r.last_seen_at as number | null),
            deletion_requested_at: r.deletion_requested_at ? iso(r.deletion_requested_at as number) : '',
            handicap: r.fog_handicap ?? '',
            handicap_set_at: iso(r.fog_handicap_set_at as number | null),
          })),
          handicapped
            ? ['id', 'callsign', 'status', 'handicap', 'handicap_set_at', 'qsos', 'last_seen_at']
            : ['id', 'callsign', 'status', 'qsos', 'aliases', 'created_at', 'last_seen_at', 'deletion_requested_at'],
        ),
      );
      return rows;
    }
    case 'show': {
      const call = parseCallsignArg(rest[0]);
      const p = await findPlayer(ctx, call);
      const [creds = [], sessions = [], aliases = [], results = [], roles = []] = await ctx.db.queryMany([
        sql`SELECT id, kind, created_at, created_by, expires_at, used_at, revoked_at FROM credentials WHERE player_id = ${p.id} ORDER BY id`,
        sql`SELECT id, created_at, last_seen_at, expires_at, revoked_at FROM sessions WHERE player_id = ${p.id} ORDER BY id DESC LIMIT 20`,
        sql`SELECT callsign, status, created_at FROM player_aliases WHERE player_id = ${p.id} ORDER BY callsign`,
        sql`SELECT game_id, eligible_qsos, consumed_qsos, score, hits, machines_destroyed, final_rank FROM game_results WHERE player_id = ${p.id} ORDER BY game_id DESC`,
        sql`SELECT granted_at FROM organisers WHERE player_id = ${p.id}`,
      ]);
      const organiserSince = roles[0] ? iso(roles[0].granted_at as number) : null;
      ctx.print(`${p.callsign} (id ${p.id}) — ${p.status}${p.display_name ? `, display name "${p.display_name}"` : ''}`);
      ctx.print(
        `Created ${iso(p.created_at)}, updated ${iso(p.updated_at)}${p.deletion_requested_at ? `, DELETION REQUESTED ${iso(p.deletion_requested_at)}` : ''}`,
      );
      ctx.print(p.fog_handicap ? `Handicap: ${p.fog_handicap === 'thick' ? 'thick fog' : 'fog'} (since ${iso(p.fog_handicap_set_at)})` : 'Handicap: none');
      ctx.print(organiserSince ? `Organiser: yes (since ${organiserSince})` : 'Organiser: no');
      ctx.print('\nCredentials (verifiers are never shown):');
      ctx.print(
        table(
          creds.map((c) => ({
            ...c,
            created_at: iso(c.created_at as number),
            expires_at: iso(c.expires_at as number | null),
            used_at: iso(c.used_at as number | null),
            revoked_at: iso(c.revoked_at as number | null),
          })),
        ),
      );
      ctx.print('\nRecent sessions:');
      ctx.print(
        table(
          sessions.map((s) => ({
            ...s,
            created_at: iso(s.created_at as number),
            last_seen_at: iso(s.last_seen_at as number),
            expires_at: iso(s.expires_at as number),
            revoked_at: iso(s.revoked_at as number | null),
          })),
        ),
      );
      ctx.print('\nAliases:');
      ctx.print(table(aliases.map((a) => ({ ...a, created_at: iso(a.created_at as number) }))));
      ctx.print('\nResults:');
      ctx.print(table(results));
      return {
        player: p,
        fogHandicap: p.fog_handicap,
        fogHandicapSetAt: p.fog_handicap_set_at === null ? null : iso(p.fog_handicap_set_at),
        organiserSince,
        credentials: creds,
        sessions,
        aliases,
        results,
      };
    }
    case 'suspend': {
      const call = parseCallsignArg(rest[0]);
      const p = await findPlayer(ctx, call);
      const warning =
        p.status === 'active' ? await organiserWarning(ctx, p, 'Suspending them closes the organiser area to them until they are reinstated.') : null;
      const done = await suspendAccount(await ctx.db.binding(), p.id, change(ctx));
      if (done.result === 'refused') refuseChange(done.reason, call);
      if (done.result === 'unchanged') {
        ctx.print(`${call} is already suspended.`);
        return { changed: false };
      }
      if (warning) ctx.warn(warning);
      ctx.print(`✔ ${call} suspended; ${done.sessionsRevoked} session(s) revoked. Their results are hidden from live leaderboards and they cannot sign in.`);
      return { changed: true, sessionsRevoked: done.sessionsRevoked };
    }
    case 'unsuspend':
    case 'reinstate': {
      const call = parseCallsignArg(rest[0]);
      const p = await findPlayer(ctx, call);
      const done = await restoreAccount(await ctx.db.binding(), p.id, change(ctx));
      if (done.result === 'refused') {
        const status = done.reason === 'deleted' ? 'deleted' : 'active';
        refuse('PLAYER_NOT_SUSPENDED', `${call} is ${status}, not suspended.`);
      }
      ctx.print(`✔ ${call} reinstated.`);
      return { changed: true };
    }
    case 'delete':
      return deletePlayer(ctx, parseCallsignArg(rest[0]));
    case 'handicap':
      return setHandicap(ctx, parseCallsignArg(rest[0]), rest[1]);
    default:
      return usage('player list|show <CALL>|suspend <CALL>|unsuspend <CALL>|delete <CALL>|handicap <CALL> fog|thick|none');
  }
}

const HANDICAP_NAME = { fog: 'fog handicap', thick: 'thick fog handicap' } as const;

/**
 * Spec 018 (ADR-0028): put one player under fog or thick fog while everyone else plays as usual,
 * or take it off. Changes what is shown, never a result, so nothing is recomputed.
 */
async function setHandicap(ctx: Ctx, call: string, value: string | undefined): Promise<unknown> {
  if (value !== 'fog' && value !== 'thick' && value !== 'none') usage(`A handicap is "fog", "thick" or "none", e.g. player handicap ${call} thick.`);
  const p = await findPlayer(ctx, call);
  const done = await setFogHandicap(await ctx.db.binding(), p.id, value === 'none' ? null : value, change(ctx));
  if (done.result === 'refused') return refuseChange(done.reason, call);
  const { from, to } = done;
  const was = from ? HANDICAP_NAME[from] : 'none';
  if (done.result === 'unchanged') {
    ctx.print(to ? `${call} already has a ${HANDICAP_NAME[to]}; nothing changed.` : `${call} has no handicap; nothing changed.`);
    return { changed: false, from, to };
  }
  ctx.print(to ? `✔ ${call}: ${HANDICAP_NAME[to]} set (was ${was}).` : `✔ ${call}: handicap removed (was ${was}).`);
  return { changed: true, from, to };
}

/** C-14 deletion: remove personal data, anonymise the row, keep completed standings. */
async function deletePlayer(ctx: Ctx, call: string): Promise<unknown> {
  const p = await findPlayer(ctx, call);
  if (p.status === 'deleted') refuse('PLAYER_DELETED', `${call} has already been deleted.`);
  const counts = await storedCounts(await ctx.db.binding(), p.id);
  const organiser = await organiserWarning(ctx, p, 'Deleting them removes the role too.');
  ctx.warn(
    `${targetLine(ctx.target)}\nDeleting ${call} (id ${p.id}): credentials, sessions, aliases, ${counts.imports} import(s), ${counts.qsos} QSO(s) and ${counts.open} provisional result(s) will be removed.\n` +
      `${counts.finalised} completed-game standing(s) are kept and shown as "Deleted player". This cannot be undone (except by restoring a backup).` +
      (p.deletion_requested_at ? '' : '\nNOTE: no deletion request is recorded for this player (organiser-initiated deletion).') +
      (organiser ? `\n${organiser}` : ''),
  );
  await confirmTyped(ctx.args, call, `Permanently delete ${call}?`);
  // The note is not stored: a deletion's audit entry must not keep the callsign.
  const done = await deleteAccount(await ctx.db.binding(), p.id, { now: ctx.now, actor: { kind: 'cli' } });
  if (done.result !== 'changed') return refuseChange(done.result === 'refused' ? done.reason : 'deleted', call);
  ctx.print(
    `✔ Deleted. The player row is now ${done.anonymisedCallsign}; completed standings show "Deleted player". Re-run "game rebuild" is not needed (provisional results were removed).`,
  );
  return { playerId: p.id, anonymisedCallsign: done.anonymisedCallsign, qsosDeleted: done.qsosDeleted, standingsKept: done.standingsKept };
}

/** Said before an account with the organiser role is suspended or deleted (spec 020); null without the role. */
async function organiserWarning(ctx: Ctx, p: PlayerRow, effect: string): Promise<string | null> {
  const all = await listOrganisers(await ctx.db.binding());
  if (!all.some((o) => o.id === p.id)) return null;
  const last = p.status === 'active' && !all.some((o) => o.id !== p.id && o.status === 'active');
  return `NOTE: ${p.callsign} is an organiser${last ? ', and the last active one: nobody will be able to use the organiser area' : ''}. ${effect}`;
}

/** The organiser role on the website (spec 020, FR-2002). The only way to make the first one or remove the last. */
async function cmdOrganiser(ctx: Ctx, sub: string | undefined, rest: string[]): Promise<unknown> {
  const db = await ctx.db.binding();
  switch (sub) {
    case 'list': {
      const all = await listOrganisers(db);
      ctx.print(all.length ? table(all.map(({ id: _id, ...o }) => o)) : 'No organisers. Make the first one with: npm run admin -- organiser add <CALL>');
      return all;
    }
    case 'add': {
      const call = parseCallsignArg(rest[0]);
      const p = await findPlayer(ctx, call);
      const done = await grantOrganiser(db, p.id, change(ctx));
      if (done.result === 'refused') return refuseChange(done.reason, call);
      ctx.print(`✔ ${call} is now an organiser. They see the Organiser link the next time they load the site.`);
      ctx.print('Organisers can read the reasons and notes of organiser actions, including --note from this tool.');
      return { changed: true };
    }
    case 'remove': {
      const call = parseCallsignArg(rest[0]);
      const p = await findPlayer(ctx, call);
      const all = await listOrganisers(db);
      if (!all.some((o) => o.id === p.id)) refuse('NOT_ORGANISER', `${call} is not an organiser.`);
      if (p.status === 'active' && !all.some((o) => o.id !== p.id && o.status === 'active')) {
        ctx.warn(`${targetLine(ctx.target)}\n${call} is the last active organiser. Without one, nobody can use the organiser area until you add another here.`);
        await confirmTyped(ctx.args, call, `Remove the last organiser, ${call}?`);
      }
      const done = await removeOrganiser(db, p.id, change(ctx));
      if (done.result === 'refused') return refuseChange(done.reason, call);
      ctx.print(`✔ ${call} is no longer an organiser. Their account is unchanged.`);
      return { changed: true };
    }
    default:
      return usage('organiser list|add <CALL>|remove <CALL>');
  }
}

async function cmdAlias(ctx: Ctx, sub: string | undefined, rest: string[]): Promise<unknown> {
  switch (sub) {
    case 'add': {
      const call = parseCallsignArg(rest[0], 'player callsign');
      const alias = parseCallsignArg(rest[1], 'alias');
      if (alias === call) refuse('ALIAS_CONFLICT', 'An alias must differ from the player callsign.');
      const p = await findPlayer(ctx, call);
      if (p.status === 'deleted') refuse('PLAYER_DELETED', `${call} has been deleted.`);
      const owner = await ctx.db.first<{ id: number }>(sql`SELECT id FROM players WHERE callsign = ${alias}`);
      if (owner) refuse('ALIAS_CONFLICT', `${alias} is already a registered player callsign.`);
      const existing = await ctx.db.first<{ id: number; player_id: number; status: string }>(
        sql`SELECT id, player_id, status FROM player_aliases WHERE callsign = ${alias}`,
      );
      if (existing && existing.player_id !== p.id) refuse('ALIAS_CONFLICT', `${alias} is already an alias (${existing.status}) of another player.`);
      if (existing && existing.status === 'approved') {
        ctx.print(`${alias} is already an approved alias of ${call}.`);
        return { changed: false };
      }
      await ctx.db.exec([
        existing
          ? sql`UPDATE player_aliases SET status = 'approved' WHERE id = ${existing.id}`
          : sql`INSERT INTO player_aliases (player_id, callsign, status, created_at) VALUES (${p.id}, ${alias}, 'approved', ${ctx.now})`,
        audit(ctx.now, 'alias.added', call, { alias, ...note(ctx) }),
      ]);
      ctx.print(
        `✔ ${alias} is now an alias of ${call}. QSOs logged as ${alias} count for ${call} on their next import (run "game rebuild" to rescore already-imported data).`,
      );
      return { changed: true };
    }
    case 'revoke': {
      const alias = parseCallsignArg(rest[0], 'alias');
      const row = await ctx.db.first<{ id: number; status: string; owner: string }>(
        sql`SELECT a.id, a.status, p.callsign AS owner FROM player_aliases a JOIN players p ON p.id = a.player_id WHERE a.callsign = ${alias}`,
      );
      if (!row) refuse('ALIAS_NOT_FOUND', `${alias} is not an alias.`);
      if (row.status === 'revoked') {
        ctx.print(`${alias} is already revoked.`);
        return { changed: false };
      }
      await ctx.db.exec([
        sql`UPDATE player_aliases SET status = 'revoked' WHERE id = ${row.id}`,
        audit(ctx.now, 'alias.revoked', row.owner, { alias, ...note(ctx) }),
      ]);
      ctx.print(`✔ Alias ${alias} revoked (previously imported QSOs are untouched).`);
      return { changed: true };
    }
    case 'list': {
      const rows = await ctx.db.query(
        sql`SELECT a.callsign AS alias, p.callsign AS player, a.status, a.created_at FROM player_aliases a JOIN players p ON p.id = a.player_id ORDER BY p.callsign, a.callsign`,
      );
      ctx.print(table(rows.map((r) => ({ ...r, created_at: iso(r.created_at as number) }))));
      return rows;
    }
    default:
      return usage('alias add <CALL> <ALIAS>|revoke <ALIAS>|list');
  }
}

async function cmdAllowlist(ctx: Ctx, sub: string | undefined, rest: string[]): Promise<unknown> {
  switch (sub) {
    case 'add': {
      if (rest.length === 0 || rest.length > 100) usage('allowlist add <CALL>... (1–100 callsigns)');
      const calls = rest.map((c) => parseCallsignArg(c));
      const n = note(ctx);
      await ctx.db.exec([
        ...calls.map(
          (c) =>
            sql`INSERT OR IGNORE INTO registration_allowlist (callsign, note, created_at) VALUES (${c}, ${(n.note as string | undefined) ?? null}, ${ctx.now})`,
        ),
        audit(ctx.now, 'allowlist.added', null, { callsigns: calls, ...n }),
      ]);
      ctx.print(`✔ Added to allowlist: ${calls.join(', ')} (only enforced when registration mode is "allowlist").`);
      return { added: calls };
    }
    case 'remove': {
      if (rest.length === 0 || rest.length > 100) usage('allowlist remove <CALL>... (1–100 callsigns)');
      const calls = rest.map((c) => parseCallsignArg(c));
      await ctx.db.exec([
        ...calls.map((c) => sql`DELETE FROM registration_allowlist WHERE callsign = ${c}`),
        audit(ctx.now, 'allowlist.removed', null, { callsigns: calls, ...note(ctx) }),
      ]);
      ctx.print(`✔ Removed from allowlist: ${calls.join(', ')} (existing accounts are not affected; suspend them if needed).`);
      return { removed: calls };
    }
    case 'list': {
      const rows = await ctx.db.query('SELECT callsign, note, created_at FROM registration_allowlist ORDER BY callsign');
      ctx.print(table(rows.map((r) => ({ ...r, created_at: iso(r.created_at as number) }))));
      return rows;
    }
    default:
      return usage('allowlist add <CALL>... [--note ..]|remove <CALL>...|list');
  }
}

async function cmdSettings(ctx: Ctx, sub: string | undefined, rest: string[]): Promise<unknown> {
  if (sub === 'get') {
    const all = await readSettings(ctx);
    if (rest[0]) {
      const v = all.get(rest[0]);
      const shown = rest[0] === 'club.logo' ? summariseSetting('club.logo', v) : v;
      ctx.print(v === undefined ? `${rest[0]} is not set (default applies).` : JSON.stringify(shown, null, 2));
      return { key: rest[0], value: shown ?? null };
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of all) out[k] = k === 'club.logo' ? summariseSetting(k, v) : v;
    for (const [k, v] of Object.entries(out))
      ctx.print(`${k} = ${k === 'game.defaultRules' ? '(rules object; use "settings get game.defaultRules")' : JSON.stringify(v)}`);
    if (all.size === 0) ctx.print('(no settings stored; defaults apply)');
    return out;
  }
  if (sub === 'set') {
    const [key, raw] = rest;
    if (!key || raw === undefined) usage('settings set <key> <json|@file.json>');
    return setSetting(ctx, key, parseSettingValue(raw));
  }
  if (sub === 'set-logo') return setLogo(ctx, rest[0]);
  if (sub === 'clear-logo') return clearLogo(ctx);
  return usage('settings get [key]|set <key> <json>|set-logo <file>|clear-logo');
}

async function cmdRecovery(ctx: Ctx, sub: string | undefined, rest: string[]): Promise<unknown> {
  if (sub !== 'issue') return usage('recovery issue <CALL>');
  const call = parseCallsignArg(rest[0]);
  const p = await findPlayer(ctx, call);
  const done = await issueRecoveryCode(await ctx.db.binding(), p.id, change(ctx));
  if (done.result !== 'changed') return refuseChange(done.result === 'refused' ? done.reason : 'not_active', call);
  const { recoveryCode: display, expiresAt, sessionsRevoked: live } = done;
  ctx.print(`Recovery code for ${call} (shown ONCE — it is not stored anywhere in readable form):\n\n    ${display}\n`);
  ctx.print(`Expires: ${iso(expiresAt)} (72 hours). ${live} session(s) were revoked; earlier unused recovery codes were superseded.`);
  ctx.print(`Hand it to ${call} privately (in person or by a channel you trust — not a public group). They open /recover on the club site,`);
  ctx.print('enter their callsign and this code, and receive a new access key. Their old access key keeps working until the code is redeemed.');
  return { callsign: call, recoveryCode: display, expiresAt: iso(expiresAt), sessionsRevoked: live };
}

async function cmdSessions(ctx: Ctx, sub: string | undefined, rest: string[]): Promise<unknown> {
  if (sub !== 'revoke') return usage('sessions revoke <CALL>');
  const call = parseCallsignArg(rest[0]);
  const p = await findPlayer(ctx, call);
  const done = await signOutEverywhere(await ctx.db.binding(), p.id, change(ctx));
  if (done.result === 'refused') return refuseChange(done.reason, call);
  const live = done.result === 'changed' ? done.sessionsRevoked : 0;
  ctx.print(`✔ ${live} session(s) of ${call} revoked. Their access key still works; issue a recovery code if the key itself may be compromised.`);
  return { revoked: live };
}

// ---------------------------------------------------------------------------------------------
// Games

/** Mirrors Worker `buildGameCreation` (INSERT OR IGNORE + seed-guarded machine insert). */
export async function buildGameCreationSql(
  monthId: string,
  rulesTemplate: GameRules,
  now: number,
  /** A replacement (spec 015): its own id, starting part-way through the month, linked to the game it replaced. */
  replacement?: { id: string; start: number; replacesGameId: string; guard: Statement },
): Promise<{ statements: Statement[]; seed: string; commitment: string; hash: string; rules: GameRules; window: { start: number; end: number } }> {
  const month = monthWindow(monthId);
  if (!month) throw new Error(`Invalid month ${monthId}`);
  const window = replacement ? { start: replacement.start, end: month.end } : month;
  const id = replacement?.id ?? monthId;
  // A template seeded before these rules existed gets the current defaults: every mode counts, and
  // contacts without a valid locator use no allowance.
  // As in the Worker: a group choice is expanded again for a new month (spec 019), not for a replacement.
  const rules: GameRules = {
    ...rulesTemplate,
    ...(rulesTemplate.modeChoice && !replacement ? expandModeChoice(rulesTemplate.modeChoice) : { modes: rulesTemplate.modes ?? 'all' }),
    locatorRequired: rulesTemplate.locatorRequired ?? true,
    engineVersion: ENGINE_VERSION,
    rulesVersion: RULES_VERSION,
  };
  const seed = randomHex(16);
  const fleet = generateFleet(seed, rules);
  const commitment = await computeFleetCommitment(seed, fleet);
  const hash = await rulesHash(rules);
  const closes = window.end + rules.submissionGraceDays * SECONDS_PER_DAY;
  return {
    seed,
    commitment,
    hash,
    rules,
    window,
    statements: [
      sql`INSERT OR IGNORE INTO games (id, starts_at, ends_at, submission_closes_at, rules_json, rules_hash, engine_version, fleet_seed, fleet_commitment, created_at, created_by, replaces_game_id)
          SELECT ${id}, ${window.start}, ${window.end}, ${closes}, ${JSON.stringify(rules)}, ${hash}, ${ENGINE_VERSION}, ${seed}, ${commitment}, ${now}, ${ACTOR}, ${replacement?.replacesGameId ?? null}
           WHERE ${replacement?.guard ?? sql`1`}`,
      ...machineInserts(id, fleet, seed),
      auditIf(
        now,
        'game.create',
        id,
        { rulesHash: hash, commitment, ...(replacement ? { replaces: replacement.replacesGameId } : {}) },
        replacement?.guard ?? sql`1`,
      ),
    ],
  };
}

function machineInserts(gameId: string, fleet: FleetMachine[], seed: string): Statement[] {
  return fleet.map(
    (m) =>
      sql`INSERT INTO machines (game_id, ordinal, type, name, length, cells_json)
          SELECT ${gameId}, ${m.ordinal}, ${m.type}, ${m.name}, ${m.length}, ${JSON.stringify(m.cells)}
           WHERE (SELECT fleet_seed FROM games WHERE id = ${gameId}) = ${seed}`,
  );
}

export interface VerifyDifference {
  player: string;
  playerId: number;
  field: string;
  stored: unknown;
  recomputed: unknown;
}

export interface VerifyReport {
  gameId: string;
  state: string;
  verified: boolean;
  playersChecked: number;
  differences: VerifyDifference[];
  notReplayable: { player: string; playerId: number; reason: 'deleted' | 'retention' }[];
  fleet: { commitmentOk: boolean; layoutOk: boolean };
}

const RESULT_FIELDS: [keyof PlayerResult, string][] = [
  ['eligibleQsos', 'eligible_qsos'],
  ['consumedQsos', 'consumed_qsos'],
  ['onBoardContacts', 'on_board_contacts'],
  ['uniqueShots', 'unique_shots'],
  ['duplicateSquareContacts', 'duplicate_square_contacts'],
  ['missingLocator', 'missing_locator'],
  ['outOfBoard', 'out_of_board'],
  ['hits', 'hits'],
  ['machinesDestroyed', 'machines_destroyed'],
  ['score', 'score'],
  ['qsosToFinalScore', 'qsos_to_final_score'],
  ['lastScoringAt', 'last_scoring_at'],
];

/**
 * Replays a game from persisted QSOs and diffs against stored game_results (and, for completed
 * games, final ranks). Per ADR-0013, players whose QSOs were removed by a processed deletion
 * or by retention are reported as "not replayable", not as differences.
 */
export async function verifyGame(ctx: Ctx, g: GameRow): Promise<VerifyReport> {
  const rules = JSON.parse(g.rules_json) as GameRules;
  const [fleetRows, qsoRows, storedRows] = await ctx.db.queryMany([
    fleetSql(g.id),
    qsosSql(g.id),
    sql`SELECT r.*, p.callsign, p.status FROM game_results r JOIN players p ON p.id = r.player_id WHERE r.game_id = ${g.id}`,
  ]);
  const fleet = fleetFromRows(fleetRows!);
  const qsos = groupQsos(qsoRows!);
  const stored = storedRows as (Record<string, unknown> & {
    player_id: number;
    callsign: string;
    status: string;
    eligible_qsos: number;
    final_rank: number | null;
  })[];
  const players = new Map<number, { callsign: string; status: string }>();
  for (const r of stored) players.set(r.player_id, { callsign: r.callsign, status: r.status });
  const missing = [...qsos.keys()].filter((id) => !players.has(id));
  if (missing.length > 0) {
    const rows = await ctx.db.query<{ id: number; callsign: string; status: string }>(
      sql`SELECT id, callsign, status FROM players WHERE id IN (${missing.map(Number)})`,
    );
    for (const r of rows) players.set(r.id, { callsign: r.callsign, status: r.status });
  }

  // Fleet integrity: the stored layout must equal generateFleet(seed, rules) and match the commitment.
  let layoutOk: boolean;
  try {
    layoutOk = JSON.stringify(generateFleet(g.fleet_seed, rules)) === JSON.stringify(fleet);
  } catch {
    layoutOk = false;
  }
  const commitmentOk = (await computeFleetCommitment(g.fleet_seed, fleet)) === g.fleet_commitment;

  const differences: VerifyDifference[] = [];
  const notReplayable: VerifyReport['notReplayable'] = [];
  const storedBy = new Map(stored.map((r) => [r.player_id, r]));
  const ids = new Set<number>([...storedBy.keys(), ...qsos.keys()]);
  let checked = 0;
  const results = await computeMonth(ctx, g, rules, fleet, qsos, ids);
  for (const pid of [...ids].sort((a, b) => a - b)) {
    const info = players.get(pid) ?? { callsign: `player:${pid}`, status: 'unknown' };
    const s = storedBy.get(pid);
    const r = results.get(pid)!;
    if (s && info.status === 'deleted') {
      notReplayable.push({ player: info.callsign, playerId: pid, reason: 'deleted' });
      continue;
    }
    if (s && g.finalised_at !== null && r.eligibleQsos < s.eligible_qsos) {
      // Raw QSOs of a completed game were purged by retention (ADR-0013).
      notReplayable.push({ player: info.callsign, playerId: pid, reason: 'retention' });
      continue;
    }
    checked++;
    if (!s) {
      if (r.eligibleQsos > 0) differences.push({ player: info.callsign, playerId: pid, field: 'row', stored: null, recomputed: 'missing game_results row' });
      continue;
    }
    for (const [k, col] of RESULT_FIELDS) {
      if ((s[col] ?? null) !== (r[k] ?? null)) differences.push({ player: info.callsign, playerId: pid, field: col, stored: s[col], recomputed: r[k] });
    }
    const ach = JSON.stringify(r.achievements);
    if (s.achievements_json !== ach)
      differences.push({ player: info.callsign, playerId: pid, field: 'achievements_json', stored: s.achievements_json, recomputed: ach });
  }

  // Completed games: stored final ranks must follow from the stored metrics of ranked rows.
  if (g.finalised_at !== null) {
    const ranked = stored.filter((r) => r.final_rank !== null);
    const expect = rankResults(
      ranked.map((r) => ({
        r,
        score: r.score as number,
        machinesDestroyed: r.machines_destroyed as number,
        hits: r.hits as number,
        qsosToFinalScore: r.qsos_to_final_score as number | null,
        lastScoringAt: r.last_scoring_at as number | null,
      })),
      (a, b) => ((a.r.display_callsign as string) < (b.r.display_callsign as string) ? -1 : 1),
    );
    for (const e of expect) {
      if (e.r.final_rank !== e.rank)
        differences.push({ player: e.r.callsign, playerId: e.r.player_id, field: 'final_rank', stored: e.r.final_rank, recomputed: e.rank });
    }
  }
  if (!layoutOk) differences.push({ player: '-', playerId: 0, field: 'fleet_layout', stored: 'machines', recomputed: 'generateFleet(seed, rules) differs' });
  if (!commitmentOk)
    differences.push({ player: '-', playerId: 0, field: 'fleet_commitment', stored: g.fleet_commitment, recomputed: 'commitment of stored fleet differs' });
  return {
    gameId: g.id,
    state: gameState(g, ctx.now),
    verified: differences.length === 0,
    playersChecked: checked,
    differences,
    notReplayable,
    fleet: { commitmentOk, layoutOk },
  };
}

function printVerify(ctx: Ctx, rep: VerifyReport): void {
  ctx.print(
    `Game ${rep.gameId} (${rep.state}): ${rep.playersChecked} player(s) replayed; fleet commitment ${rep.fleet.commitmentOk ? 'OK' : 'MISMATCH'}, layout ${rep.fleet.layoutOk ? 'OK' : 'MISMATCH'}.`,
  );
  for (const n of rep.notReplayable) ctx.print(`  not replayable (${n.reason}): ${n.player}`);
  if (rep.differences.length === 0) ctx.print('✔ Stored results match the replay exactly.');
  else {
    ctx.print(`✖ ${rep.differences.length} difference(s):`);
    ctx.print(table(rep.differences.map((d) => ({ player: d.player, field: d.field, stored: d.stored, recomputed: d.recomputed }))));
  }
}

async function cmdGame(ctx: Ctx, sub: string | undefined, rest: string[]): Promise<unknown> {
  switch (sub) {
    case 'list': {
      const limit = intFlag(ctx, 'limit', 24, 1, 1000);
      const rows = await ctx.db.query<GameRow & { players: number; qsos: number }>(
        sql`SELECT g.*, (SELECT COUNT(*) FROM game_results r JOIN players p ON p.id = r.player_id WHERE r.game_id = g.id AND r.eligible_qsos > 0 AND p.status = 'active') AS players,
                   (SELECT COUNT(*) FROM qsos q WHERE q.game_id = g.id) AS qsos
              FROM games g ORDER BY g.id DESC LIMIT ${limit}`,
      );
      const out = rows.map((g) => ({
        id: g.id,
        state: gameState(g, ctx.now),
        startsAt: iso(g.starts_at),
        endsAt: iso(g.ends_at),
        submissionClosesAt: iso(g.submission_closes_at),
        players: g.players,
        qsos: g.qsos,
        finalisedAt: iso(g.finalised_at),
      }));
      ctx.print(table(out));
      return out;
    }
    case 'inspect': {
      const id = parseGameIdArg(rest[0]);
      const g = await requireGame(ctx, id);
      const rules = JSON.parse(g.rules_json) as GameRules;
      const c = await ctx.db.first<{ qsos: number; players: number; results: number }>(
        sql`SELECT (SELECT COUNT(*) FROM qsos WHERE game_id = ${id}) AS qsos, (SELECT COUNT(DISTINCT player_id) FROM qsos WHERE game_id = ${id}) AS players, (SELECT COUNT(*) FROM game_results WHERE game_id = ${id}) AS results`,
      );
      const data: Record<string, unknown> = {
        id,
        state: gameState(g, ctx.now),
        startsAt: iso(g.starts_at),
        endsAt: iso(g.ends_at),
        submissionClosesAt: iso(g.submission_closes_at),
        finalisedAt: iso(g.finalised_at),
        createdAt: iso(g.created_at),
        createdBy: g.created_by,
        engineVersion: g.engine_version,
        rulesHash: g.rules_hash,
        fleetCommitment: g.fleet_commitment,
        fleetRevealed: g.fleet_revealed === 1,
        rules: {
          qsoAllowance: rules.qsoAllowance,
          fleet: rules.fleet.map((m) => `${m.name} (${m.length})`),
          scoring: rules.scoring,
          submissionGraceDays: rules.submissionGraceDays,
          region: rules.region?.id,
          hideFleet: rules.hideFleet === true,
          fog: rules.fog ?? 'none',
        },
        qsos: c?.qsos ?? 0,
        playersWithQsos: c?.players ?? 0,
        resultRows: c?.results ?? 0,
      };
      for (const [k, v] of Object.entries(data)) ctx.print(`${k.padEnd(20)} ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`);
      if (ctx.args.flags['show-fleet'] === true) {
        const secret = g.fleet_revealed !== 1;
        if (secret) {
          ctx.warn(
            `WARNING: the fleet of ${id} is SECRET until the game is completed. Do not share or screenshot this output; anyone who sees it can win unfairly.`,
          );
          await ctx.db.exec([audit(ctx.now, 'game.fleet_inspected', id, note(ctx))]);
        }
        const fleet = await loadFleet(ctx, id);
        data.fleet = fleet;
        if (g.fleet_revealed === 1) data.fleetSeed = g.fleet_seed;
        ctx.print(table(fleet.map((m) => ({ ordinal: m.ordinal, type: m.type, name: m.name, length: m.length, cells: m.cells.join(',') }))));
      }
      return data;
    }
    case 'prepare': {
      const id = rest[0] ? parseMonthIdArg(rest[0]) : addMonths(monthIdOf(ctx.now), 1);
      const window = monthWindow(id)!;
      if (ctx.now >= window.end) refuse('GAME_IN_PAST', `${id} has already ended; only current or future months can be prepared.`);
      const existing = await getGame(ctx, id);
      if (existing) {
        ctx.print(`Game ${id} already exists (${gameState(existing, ctx.now)}); nothing changed.`);
        return { created: false, id };
      }
      // --hit-mode, --armour, --hide-fleet, --fog, --upload-within, --region, --fleet, --modes, --bands: this
      // month only, without changing the default rules (ADR-0016, ADR-0021, ADR-0022).
      const rules = rulesFromFlags(ctx.args.flags, await effectiveDefaultRules(ctx), id);
      let built;
      try {
        built = await buildGameCreationSql(id, rules, ctx.now);
      } catch (e) {
        if (e instanceof FleetPlacementError) refuse('FLEET_PLACEMENT_IMPOSSIBLE', e.message);
        throw e;
      }
      await ctx.db.exec(built.statements);
      const after = await getGame(ctx, id);
      const created = after?.fleet_seed === built.seed;
      ctx.print(
        created
          ? `✔ Game ${id} prepared on ${rules.region.name}${describeSpecialRules(rules)}: ${describeModes(rules)}, ${describeBands(rules)}, fleet ${rules.fleet.map((m) => m.length).join('/')}. Rules hash ${built.hash}, fleet commitment ${built.commitment}.`
          : `Game ${id} was created concurrently by the Worker; nothing changed.`,
      );
      return { created, id, rulesHash: built.hash, fleetCommitment: built.commitment };
    }
    case 'replace':
      return replaceGame(ctx, parseGameIdArg(rest[0]));
    case 'regenerate': {
      const id = parseGameIdArg(rest[0]);
      const g = await requireGame(ctx, id);
      if (g.finalised_at !== null) refuse('GAME_COMPLETED', `${id} is completed.`);
      if (ctx.now >= g.starts_at) refuse('GAME_STARTED', `${id} has already started; its fleet can no longer be regenerated.`);
      const q = (await ctx.db.first<{ n: number }>(sql`SELECT COUNT(*) AS n FROM qsos WHERE game_id = ${id}`))?.n ?? 0;
      if (q > 0) refuse('GAME_HAS_QSOS', `${id} already has ${q} QSO(s).`);
      ctx.warn(`${targetLine(ctx.target)}\nThis replaces the hidden fleet of ${id} with a new random one and publishes a new commitment.`);
      await confirmTyped(ctx.args, id, `Regenerate the fleet of ${id}?`);
      const rules = JSON.parse(g.rules_json) as GameRules;
      const seed = randomHex(16);
      const fleet = generateFleet(seed, rules);
      const commitment = await computeFleetCommitment(seed, fleet);
      await ctx.db.exec([
        sql`UPDATE games SET fleet_seed = ${seed}, fleet_commitment = ${commitment}
             WHERE id = ${id} AND finalised_at IS NULL AND starts_at > ${ctx.now} AND NOT EXISTS (SELECT 1 FROM qsos WHERE game_id = ${id})`,
        sql`DELETE FROM machines WHERE game_id = ${id} AND (SELECT fleet_seed FROM games WHERE id = ${id}) = ${seed}`,
        ...machineInserts(id, fleet, seed),
        audit(ctx.now, 'game.regenerate', id, { previousCommitment: g.fleet_commitment, commitment, ...note(ctx) }),
      ]);
      const after = await requireGame(ctx, id);
      if (after.fleet_seed !== seed) refuse('GAME_CHANGED', 'The game changed concurrently (started or received QSOs); fleet not regenerated.');
      ctx.print(`✔ Fleet of ${id} regenerated. New commitment ${commitment}.`);
      return { id, fleetCommitment: commitment };
    }
    case 'rebuild': {
      const id = parseGameIdArg(rest[0]);
      const g = await requireGame(ctx, id);
      if (g.finalised_at !== null) refuse('GAME_COMPLETED', `${id} is completed; final standings are never rewritten. Use "game verify ${id}" instead.`);
      const { players, qsos } = await recomputeResults(ctx, g, (n) => [audit(ctx.now, 'game.rebuild', id, { players: n, ...note(ctx) })]);
      ctx.print(`✔ Recomputed ${players} player result(s) for ${id} from ${qsos} stored QSO(s).`);
      return { id, players };
    }
    case 'load':
      return loadLog(ctx, parseGameIdArg(rest[0]), rest[1]);
    case 'set-modes':
      return amendCountingRules(ctx, parseGameIdArg(rest[0]), { modes: parseModesArg(rest[1]) });
    case 'require-locator':
      return amendCountingRules(ctx, parseGameIdArg(rest[0]), { locatorRequired: parseYesNoArg(rest[1]) });
    case 'set-bands': {
      // Bands are fixed once a month starts; before then (no contacts yet) they may still be set,
      // just as the fleet may be regenerated before the start.
      const id = parseGameIdArg(rest[0]);
      const bands = parseBandsArg(rest[1]);
      const g = await requireGame(ctx, id);
      if (ctx.now >= g.starts_at) refuse('GAME_STARTED', `${id} has already started; its bands can no longer change.`);
      return amendCountingRules(ctx, id, { bands });
    }
    case 'verify':
    case 'replay-verify': {
      const ids =
        ctx.args.flags.all === true ? (await ctx.db.query<{ id: string }>('SELECT id FROM games ORDER BY id')).map((r) => r.id) : [parseGameIdArg(rest[0])];
      const reports: VerifyReport[] = [];
      for (const id of ids) {
        const rep = await verifyGame(ctx, await requireGame(ctx, id));
        printVerify(ctx, rep);
        reports.push(rep);
      }
      if (reports.some((r) => !r.verified)) ctx.exitCode = EXIT.DIFFERENCES;
      return ids.length === 1 ? reports[0] : reports;
    }
    case 'finalise':
    case 'finalize':
      return finaliseGame(ctx, parseGameIdArg(rest[0]));
    case 'dispute':
      return dispute(ctx, parseGameIdArg(rest[0]), parseCallsignArg(rest[1]));
    default:
      return usage(
        'game list|inspect <ID> [--show-fleet]|load <ID> <file> [--merge FROM=TO,...] [--dry-run]|prepare [ID] [--region ID] [--fleet PRESET] [--hit-mode shared|team] [--armour N] [--hide-fleet] [--fog [thick]] [--upload-within HOURS] [--modes LIST] [--bands LIST]|replace <ID> [same options as prepare] [--dry-run]|regenerate <ID>|set-modes <ID> <all|MODE,...>|require-locator <ID> <yes|no>|set-bands <ID> <all|BAND,...>|finalise <ID> [--allow-early]|rebuild <ID>|verify <ID>|dispute <ID> <CALL>',
      );
  }
}

/**
 * The one audited exception to frozen rules (constitution IV, ADR-0014): for a game that is not yet
 * completed, an organiser may change its counting rules, i.e. which modes count (`modes`) and
 * whether contacts without a valid locator use allowance (`locatorRequired`). The fleet and its
 * published commitment never change; the rules hash does, the change is audited and every player's
 * result is recomputed.
 */
/** Recomputes and stores every result of a game from its stored QSOs (`game rebuild`, `game load`). */
async function recomputeResults(ctx: Ctx, g: GameRow, extra: (players: number) => Statement[]): Promise<{ players: number; qsos: number }> {
  const id = g.id;
  const rules = JSON.parse(g.rules_json) as GameRules;
  const [fleetRows, qsoRows, existing] = await ctx.db.queryMany([fleetSql(id), qsosSql(id), sql`SELECT player_id FROM game_results WHERE game_id = ${id}`]);
  const fleet = fleetFromRows(fleetRows!);
  const qsos = groupQsos(qsoRows!);
  const ids = new Set<number>([...qsos.keys(), ...existing!.map((r) => r.player_id as number)]);
  const results = await computeMonth(ctx, g, rules, fleet, qsos, ids);
  const statements = [...ids].map((pid) => upsertResultSql(id, pid, results.get(pid)!, ctx.now));
  await ctx.db.exec([...statements, ...extra(ids.size)]);
  return { players: ids.size, qsos: [...qsos.values()].reduce((a, l) => a + l.length, 0) };
}

/** `--merge MOIEP=M0IEP,...`: operator names in the file to load as another callsign. */
export function parseMergeArg(input: unknown): Map<string, string> {
  const out = new Map<string, string>();
  if (input === undefined) return out;
  if (typeof input !== 'string') return usage('--merge FROM=TO[,FROM=TO...]');
  for (const pair of input
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)) {
    const [from, to] = pair.split('=').map((x) => x.trim().toUpperCase());
    if (!from || !to) return usage('--merge FROM=TO[,FROM=TO...]');
    out.set(from, parseCallsignArg(to, `--merge target for ${from}`));
  }
  return out;
}

/** Rows per QSO insert statement (D1 limits the size of one SQL statement). */
const LOAD_CHUNK = 200;

interface LoadedQso {
  fingerprint: string;
  stationCallsign: string;
  stationSource: string;
  workedCallsign: string;
  qsoAt: number;
  band: string;
  mode: string;
  locator: string | null;
}

interface LoadOperator {
  callsign: string;
  records: number;
  accepted: LoadedQso[];
  rejected: Record<string, number>;
  playerId: number | null;
  status: 'new' | 'existing' | 'skipped';
  skipReason?: string;
}

/**
 * `game load`: the organiser uploads a club log export (CSV with one row per contact and the
 * operator in PartitionKey, or ADIF) into an open month on members' behalf. Each operator's contacts
 * go through the same validation, attribution, deduplication and counting rules as a browser upload;
 * missing players are created without credentials (members get a key by registering on the site, or with a recovery code).
 */
async function loadLog(ctx: Ctx, id: string, file: string | undefined): Promise<unknown> {
  if (!file) return usage('game load <YYYY-MM> <club.csv|log.adi|dir> [--merge FROM=TO,...] [--dry-run]');
  if (!existsSync(file)) refuse('FILE_NOT_FOUND', `No such file or directory: ${file}`);
  const g = await requireGame(ctx, id);
  if (g.finalised_at !== null) refuse('GAME_COMPLETED', `${id} is completed; its results are final.`);
  if (ctx.now > g.submission_closes_at) refuse('GAME_CLOSED', `${id} stopped accepting contacts at ${iso(g.submission_closes_at)}.`);
  const rules = JSON.parse(g.rules_json) as GameRules;
  const merges = parseMergeArg(ctx.args.flags.merge);
  const dryRun = ctx.args.flags['dry-run'] === true;

  // Group the file by operator (after merges), keeping only rows dated in this month.
  const prefix = id.replace('-', '');
  const byOp = new Map<string, QsoInput[]>();
  const invalidOps = new Map<string, number>();
  for (const r of loadHistorical(file)) {
    if (!r.input.date.startsWith(prefix)) continue;
    const call = normalizeCallsign(merges.get(r.player) ?? r.player);
    if (!isValidBaseCallsign(call)) {
      invalidOps.set(r.player, (invalidOps.get(r.player) ?? 0) + 1);
      continue;
    }
    let list = byOp.get(call);
    if (!list) byOp.set(call, (list = []));
    list.push(r.input);
  }
  if (byOp.size === 0) refuse('NOTHING_TO_LOAD', `No contacts dated in ${id} with a valid operator callsign in ${basename(file)}.`);

  const calls = [...byOp.keys()].sort();
  const [playerRows, aliasRows] = await ctx.db.queryMany([
    sql`SELECT id, callsign, status FROM players WHERE callsign IN (${calls})`,
    sql`SELECT a.callsign, p.callsign AS owner FROM player_aliases a JOIN players p ON p.id = a.player_id WHERE a.status = 'approved' AND a.callsign IN (${calls})`,
  ]);
  const players = new Map(playerRows!.map((r) => [r.callsign as string, { id: r.id as number, status: r.status as string }]));
  const aliases = new Map(aliasRows!.map((r) => [r.callsign as string, r.owner as string]));

  const ops: LoadOperator[] = [];
  for (const call of calls) {
    const records = byOp.get(call)!;
    const op: LoadOperator = { callsign: call, records: records.length, accepted: [], rejected: {}, playerId: null, status: 'new' };
    ops.push(op);
    const p = players.get(call);
    if (aliases.has(call)) {
      op.status = 'skipped';
      op.skipReason = `alias of ${aliases.get(call)}; use --merge ${call}=${aliases.get(call)}`;
      continue;
    }
    if (p && p.status !== 'active') {
      op.status = 'skipped';
      op.skipReason = `player is ${p.status}`;
      continue;
    }
    if (p) {
      op.status = 'existing';
      op.playerId = p.id;
    }
    const bump = (reason: string) => (op.rejected[reason] = (op.rejected[reason] ?? 0) + 1);
    const prepared = prepareQsos(records, { callsign: call, aliases: [] });
    for (const r of prepared.rejected) bump(r.reason);
    for (const q of prepared.accepted) {
      if (q.monthId !== id) bump('OUTSIDE_OPEN_GAMES');
      else if (q.qsoAt > ctx.now + 300) bump('INVALID_DATETIME');
      else if (!isModeAllowed(rules, q.mode)) bump('MODE_NOT_ALLOWED');
      else if (!isBandAllowed(rules, q.band)) bump('BAND_NOT_ALLOWED');
      else
        op.accepted.push({
          fingerprint: q.fingerprint,
          stationCallsign: q.stationCallsign,
          stationSource: q.stationSource,
          workedCallsign: q.workedCallsign,
          qsoAt: q.qsoAt,
          band: q.band,
          mode: q.mode,
          locator: q.locator,
        });
    }
  }

  // Contacts these players already have in the game are duplicates (the upsert keeps one copy).
  const existingIds = ops.filter((o) => o.playerId !== null).map((o) => o.playerId!);
  const known = new Set(
    existingIds.length
      ? (
          await ctx.db.query<{ player_id: number; fingerprint: string }>(
            sql`SELECT player_id, fingerprint FROM qsos WHERE game_id = ${id} AND player_id IN (${existingIds.map(Number)})`,
          )
        ).map((r) => `${r.player_id}|${r.fingerprint}`)
      : [],
  );
  const dupes = (o: LoadOperator) => (o.playerId === null ? 0 : o.accepted.filter((q) => known.has(`${o.playerId}|${q.fingerprint}`)).length);

  ctx.print(`${dryRun ? 'Dry run: would load' : 'Loading'} ${basename(file)} into ${id} (${describeModes(rules)}, ${describeBands(rules)}):`);
  ctx.print(
    table(
      ops.map((o) => ({
        operator: o.callsign,
        player: o.status === 'skipped' ? `skipped: ${o.skipReason}` : o.status,
        contacts: o.records,
        new: o.accepted.length - dupes(o),
        duplicate: dupes(o),
        rejected:
          Object.entries(o.rejected)
            .map(([k, n]) => `${n} ${k}`)
            .join(', ') || '0',
      })),
    ),
  );
  for (const [name, n] of invalidOps) ctx.warn(`Skipped ${n} contact(s) for "${name}": not a valid callsign.`);
  const loadable = ops.filter((o) => o.status !== 'skipped' && o.accepted.length > 0);
  const created = loadable.filter((o) => o.status === 'new');
  const summary = {
    id,
    dryRun,
    operators: ops.map((o) => ({
      callsign: o.callsign,
      status: o.status,
      contacts: o.records,
      accepted: o.accepted.length,
      duplicate: dupes(o),
      rejected: o.rejected,
      skipReason: o.skipReason,
    })),
    newPlayers: created.map((o) => o.callsign),
  };
  if (dryRun || loadable.length === 0) {
    if (!dryRun) ctx.print('Nothing to load.');
    return summary;
  }

  const total = loadable.reduce((n, o) => n + o.accepted.length, 0);
  await confirmTyped(
    ctx.args,
    id,
    `Load ${total} contact(s) for ${loadable.length} operator(s) into ${id}${created.length ? `, creating ${created.length} player(s) without access keys (${created.map((o) => o.callsign).join(', ')})` : ''}?`,
  );

  if (created.length)
    await ctx.db.exec(
      created.map(
        (o) =>
          sql`INSERT INTO players (callsign, status, created_at, updated_at) VALUES (${o.callsign}, 'active', ${ctx.now}, ${ctx.now}) ON CONFLICT (callsign) DO NOTHING`,
      ),
    );
  const ids = new Map(
    (await ctx.db.query<{ id: number; callsign: string }>(sql`SELECT id, callsign FROM players WHERE callsign IN (${loadable.map((o) => o.callsign)})`)).map(
      (r) => [r.callsign, r.id],
    ),
  );
  const source = `organiser load: ${basename(file)}`.slice(0, 100);
  const statements: Statement[] = [];
  for (const o of loadable) {
    const pid = ids.get(o.callsign);
    if (pid === undefined) return refuse('PLAYER_MISSING', `Could not create player ${o.callsign}.`);
    const importId = randomUUID().replace(/-/g, '');
    const dup = dupes(o);
    const rejected = Object.values(o.rejected).reduce((a, n) => a + n, 0);
    statements.push(
      sql`INSERT INTO imports (id, player_id, client_token, mode, source, status, batch_count, records_received, records_accepted, records_duplicate, records_rejected,
             affected_games_json, created_at, updated_at, completed_at)
           VALUES (${importId}, ${pid}, ${`organiser-${importId}`}, 'merge', ${source}, 'completed', 1, ${o.records}, ${o.accepted.length - dup}, ${dup}, ${rejected},
             ${JSON.stringify([id])}, ${ctx.now}, ${ctx.now}, ${ctx.now})`,
      sql`INSERT INTO import_batches (import_id, batch_index, record_count, accepted, duplicate, rejected, received_at)
           VALUES (${importId}, 0, ${o.records}, ${o.accepted.length - dup}, ${dup}, ${rejected}, ${ctx.now})`,
    );
    for (let i = 0; i < o.accepted.length; i += LOAD_CHUNK) {
      const payload = JSON.stringify(
        o.accepted
          .slice(i, i + LOAD_CHUNK)
          .map((q) => ({ f: q.fingerprint, s: q.stationCallsign, ss: q.stationSource, w: q.workedCallsign, t: q.qsoAt, b: q.band, m: q.mode, l: q.locator })),
      );
      // Same upsert as the Worker's import (apps/worker/src/routes/imports.ts), so stored data never depends on upload order.
      // received_at NULL: contacts an organiser loads for a member are exempt from upload deadlines
      // (ADR-0022), including ones the member had already uploaded late.
      statements.push(
        sql`INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
             SELECT ${pid}, ${id}, json_extract(value, '$.f'), json_extract(value, '$.s'), json_extract(value, '$.ss'), json_extract(value, '$.w'),
                    json_extract(value, '$.t'), json_extract(value, '$.b'), json_extract(value, '$.m'), json_extract(value, '$.l'), ${importId}, ${importId}, ${ctx.now}
               FROM json_each(${payload})
              WHERE (SELECT finalised_at FROM games WHERE id = ${id}) IS NULL
             ON CONFLICT (player_id, fingerprint) DO UPDATE SET last_import_id = excluded.last_import_id, received_at = NULL,
               -- As the Worker (ADR-0024): a valid stored square never changes; use "qso remove" to correct one.
               locator = CASE
                 WHEN qsos.locator GLOB '[A-R][A-R][0-9][0-9]*' THEN qsos.locator
                 WHEN excluded.locator GLOB '[A-R][A-R][0-9][0-9]*' THEN excluded.locator
                 ELSE COALESCE(qsos.locator, excluded.locator) END`,
      );
    }
  }
  statements.push(
    audit(ctx.now, 'game.load', id, {
      source: basename(file),
      operators: loadable.map((o) => o.callsign),
      createdPlayers: created.map((o) => o.callsign),
      merges: Object.fromEntries(merges),
      contacts: total,
      ...note(ctx),
    }),
  );
  await ctx.db.exec(statements);
  const { players: recomputed } = await recomputeResults(ctx, g, (n) => [audit(ctx.now, 'game.rebuild', id, { players: n, after: 'game.load', ...note(ctx) })]);

  const standings = await ctx.db.query<{
    callsign: string;
    score: number;
    hits: number;
    machines_destroyed: number;
    unique_shots: number;
    consumed_qsos: number;
  }>(
    sql`SELECT p.callsign, r.score, r.hits, r.machines_destroyed, r.unique_shots, r.consumed_qsos FROM game_results r JOIN players p ON p.id = r.player_id
      WHERE r.game_id = ${id} AND p.status = 'active' ORDER BY r.score DESC, r.hits DESC, p.callsign`,
  );
  ctx.print(`✔ Loaded ${total} contact(s). Recomputed ${recomputed} player result(s). Standings for ${id}:`);
  ctx.print(
    table(
      standings.map((r) => ({
        callsign: r.callsign,
        score: r.score,
        hits: r.hits,
        destroyed: r.machines_destroyed,
        shots: r.unique_shots,
        'QSOs used': r.consumed_qsos,
      })),
    ),
  );
  if (created.length)
    ctx.print(
      'New players have no access key. The first person to register the callsign on the site gets it; to choose who, send the member a code from "recovery issue <CALL>".',
    );
  return { ...summary, players: recomputed, standings };
}

async function amendCountingRules(
  ctx: Ctx,
  id: string,
  patch: { modes?: 'all' | string[]; locatorRequired?: boolean; bands?: 'all' | string[] },
): Promise<unknown> {
  const g = await requireGame(ctx, id);
  if (g.finalised_at !== null) refuse('GAME_COMPLETED', `${id} is completed; its rules can never change.`);
  const rules = JSON.parse(g.rules_json) as GameRules;
  // A modes change may name groups (spec 019): they are expanded into `modes` with the installed kit.
  const { modes: modesPatch, ...otherPatch } = patch;
  const next: GameRules =
    modesPatch !== undefined
      ? { ...withModes(rules, modesPatch), ...otherPatch, rulesVersion: RULES_VERSION }
      : { ...rules, ...patch, rulesVersion: RULES_VERSION };
  try {
    validateRules(next);
  } catch (e) {
    throw new CliError('INVALID_RULES', e instanceof RulesError ? e.message : 'invalid rules', EXIT.USAGE);
  }
  const describe = (r: GameRules) =>
    patch.bands !== undefined
      ? `counting ${describeBands(r)}`
      : patch.modes !== undefined
        ? `counting ${describeModes(r)}`
        : r.locatorRequired
          ? 'ignoring contacts without a valid locator'
          : 'letting contacts without a locator use allowance';
  const hash = await rulesHash(next);
  if (hash === (await rulesHash(rules))) {
    ctx.print(`${id} is already ${describe(rules)}; nothing changed.`);
    return { id, changed: false };
  }
  const modes = modesPatch === undefined ? undefined : next.modes;
  const dropped =
    modes === undefined || modes === 'all'
      ? 0
      : ((
          await ctx.db.first<{ n: number }>(
            sql`SELECT COUNT(*) AS n FROM qsos WHERE game_id = ${id} AND mode NOT IN (SELECT value FROM json_each(${JSON.stringify(modes)}))`,
          )
        )?.n ?? 0);
  ctx.warn(
    `${targetLine(ctx.target)}\nThis changes ${id} from ${describe(rules)} to ${describe(next)}.\n` +
      `The rules hash changes (${g.rules_hash.slice(0, 12)}… to ${hash.slice(0, 12)}…); the fleet and its commitment do not.\n` +
      `All results for ${id} are recomputed from stored QSOs; scores can go up or down.` +
      (modes !== undefined ? ' Contacts in newly counted modes only appear after players upload their logs again.' : '') +
      (dropped ? `\n${dropped} stored QSO(s) in modes that no longer count will be deleted.` : ''),
  );
  await confirmTyped(ctx.args, id, `Change the counting rules of ${id}?`);
  const [fleetRows, qsoRows, existing] = await ctx.db.queryMany([fleetSql(id), qsosSql(id), sql`SELECT player_id FROM game_results WHERE game_id = ${id}`]);
  const fleet = fleetFromRows(fleetRows!);
  const qsos = groupQsos(qsoRows!);
  const ids = new Set<number>([...qsos.keys(), ...existing!.map((r) => r.player_id as number)]);
  const statements: Statement[] = [
    sql`UPDATE games SET rules_json = ${JSON.stringify(next)}, rules_hash = ${hash} WHERE id = ${id} AND finalised_at IS NULL AND rules_hash = ${g.rules_hash}`,
  ];
  if (modes !== undefined && modes !== 'all')
    statements.push(sql`DELETE FROM qsos WHERE game_id = ${id} AND mode NOT IN (SELECT value FROM json_each(${JSON.stringify(modes)}))`);
  const results = await computeMonth(ctx, g, next, fleet, qsos, ids);
  for (const pid of ids) statements.push(upsertResultSql(id, pid, results.get(pid)!, ctx.now));
  statements.push(
    audit(ctx.now, patch.bands !== undefined ? 'game.set_bands' : modes !== undefined ? 'game.set_modes' : 'game.set_locator_rule', id, {
      // For modes, the organiser's choice (it may hold groups); the expanded lists too when either side has groups.
      from:
        patch.bands !== undefined ? (rules.bands ?? 'all') : modes !== undefined ? (rules.modeChoice ?? rules.modes ?? null) : (rules.locatorRequired ?? null),
      to: patch.bands !== undefined ? patch.bands : modes !== undefined ? (next.modeChoice ?? next.modes) : patch.locatorRequired,
      ...(modes !== undefined && (rules.modeChoice || next.modeChoice) ? { fromModes: rules.modes ?? null, toModes: next.modes } : {}),
      previousRulesHash: g.rules_hash,
      rulesHash: hash,
      deletedQsos: dropped,
      players: ids.size,
      ...note(ctx),
    }),
  );
  await ctx.db.exec(statements);
  const after = await requireGame(ctx, id);
  if (after.rules_hash !== hash) refuse('GAME_CHANGED', `${id} changed concurrently (finalised or amended); rules not changed.`);
  ctx.print(`✔ ${id} is now ${describe(next)}. Recomputed ${ids.size} player result(s). New rules hash ${hash}.`);
  if (modes !== undefined && widensModes(rules.modes ?? LEGACY_MODES, modes ?? LEGACY_MODES))
    ctx.print('  Ask players to upload their logs again so contacts in the newly counted modes are added.');
  return { id, changed: true, ...patch, rulesHash: hash, players: ids.size, deletedQsos: dropped };
}

/** Mirrors Worker `maybeFinalise`, with a replay-verify pre-check. */
/** Test seam: runs between reading the game and writing the replacement (scripts/test/integration.test.ts). */
export const replaceHooks: { beforeWrite?: () => Promise<unknown> } = {};

/**
 * `game replace <GAME_ID> [prepare options]` (spec 015, ADR-0025): ends the game being played now at
 * this moment, finalises it, and starts a replacement that runs to the end of the month with the old
 * game's rules changed only by the options given and a new fleet. One guarded batch: if contacts
 * arrive for the old game while this runs, nothing changes and the organiser runs it again.
 */
async function replaceGame(ctx: Ctx, id: string): Promise<unknown> {
  const g = await requireGame(ctx, id);
  const state = gameState(g, ctx.now);
  if (state !== 'active')
    refuse(
      'GAME_NOT_ACTIVE',
      `${id} is ${state}; only the game being played now can be replaced.${state === 'scheduled' ? ` Before it starts, use "game regenerate ${id}" for a new fleet.` : ''}`,
    );
  const { monthId, seq } = parseGameId(id)!;
  if (seq >= MAX_GAMES_PER_MONTH) refuse('TOO_MANY_REPLACEMENTS', `${monthId} already has ${MAX_GAMES_PER_MONTH} games; it cannot have another.`);
  const newId = replacementId(monthId, seq + 1);
  if (await getGame(ctx, newId)) refuse('GAME_EXISTS', `${newId} already exists.`);
  const oldRules = JSON.parse(g.rules_json) as GameRules;
  const at = ctx.now;
  const rules = rulesFromFlags(ctx.args.flags, oldRules, newId);

  // The old game's results over its shortened window, and the state they were computed from.
  const [fleetRows, qsoRows, existing, basis] = await ctx.db.queryMany([
    fleetSql(id),
    qsosSql(id),
    sql`SELECT player_id FROM game_results WHERE game_id = ${id}`,
    sql`SELECT COUNT(*) AS n, COALESCE(MAX(id), 0) AS m FROM qsos WHERE game_id = ${id}`,
  ]);
  const fleet = fleetFromRows(fleetRows!);
  const qsos = groupQsos(qsoRows!);
  const ids = new Set<number>([...qsos.keys(), ...existing!.map((r) => r.player_id as number)]);
  const results = await computeMonth(ctx, { ...g, ends_at: at, submission_closes_at: at }, oldRules, fleet, qsos, ids);
  const players = ids.size
    ? await ctx.db.query<{ id: number; callsign: string; status: string }>(sql`SELECT id, callsign, status FROM players WHERE id IN (${[...ids]})`)
    : [];
  const rows: FinaliseRow[] = players
    .filter((p) => p.status === 'active' && results.get(p.id)!.eligibleQsos > 0)
    .map((p) => {
      const r = results.get(p.id)!;
      return {
        player_id: p.id,
        callsign: p.callsign,
        score: r.score,
        machines_destroyed: r.machinesDestroyed,
        hits: r.hits,
        qsos_to_final_score: r.qsosToFinalScore,
        last_scoring_at: r.lastScoringAt,
        shots_json: JSON.stringify(shotRecord(r)),
      };
    });
  const { n, m } = basis![0] as { n: number; m: number };
  const guard = sql`(SELECT finalised_at FROM games WHERE id = ${id}) IS NULL
    AND (SELECT COUNT(*) FROM qsos WHERE game_id = ${id}) = ${n} AND (SELECT COALESCE(MAX(id), 0) FROM qsos WHERE game_id = ${id}) = ${m}`;

  let built;
  try {
    built = await buildGameCreationSql(monthId, rules, at, { id: newId, start: at, replacesGameId: id, guard });
  } catch (e) {
    if (e instanceof FleetPlacementError) refuse('FLEET_PLACEMENT_IMPOSSIBLE', e.message);
    throw e;
  }
  const closes = built.window.end + built.rules.submissionGraceDays * SECONDS_PER_DAY;
  const replacement = {
    id: newId,
    name: gameDisplayName(newId),
    startsAt: iso(at),
    endsAt: iso(built.window.end),
    submissionClosesAt: iso(closes),
    rulesHash: built.hash,
    fleetCommitment: built.commitment,
  };
  const left = built.window.end - at;
  ctx.print(
    [
      `Replace ${id} (${gameDisplayName(id)}): ${rows.length} ranked player(s), ${n} stored contact(s).`,
      `  ${id} ends now (${iso(at)}), is finalised with its standings as they are, and accepts no more uploads.`,
      `  ${newId} (${replacement.name}) runs ${replacement.startsAt} to ${replacement.endsAt}, uploads until ${replacement.submissionClosesAt}.`,
      `  Rules: ${built.rules.region.name}${describeSpecialRules(built.rules)}: ${describeModes(built.rules)}, ${describeBands(built.rules)}, fleet ${built.rules.fleet.map((x) => x.length).join('/')}.`,
      `  Rules hash ${built.hash}, fleet commitment ${built.commitment}.`,
    ].join('\n'),
  );
  if (left < SECONDS_PER_DAY) ctx.warn(`Only ${Math.max(0, Math.round(left / 3600))} hour(s) of the month remain for ${newId}.`);
  if (ctx.args.flags['dry-run'] === true) {
    ctx.print('Dry run: nothing was changed.');
    return { dryRun: true, replaced: { id, players: rows.length }, replacement };
  }
  ctx.warn(`${targetLine(ctx.target)}\nReplacing ${id} ends it now, freezes its standings permanently and STOPS ACCEPTING UPLOADS for it.`);
  await confirmTyped(ctx.args, id, `Replace ${id} with ${newId}?`);
  await replaceHooks.beforeWrite?.();

  const fin = finaliseStatements(ctx, id, oldRules, rows, fleet, guard, { early: true, replaced: true, replacement: newId, ...note(ctx) });
  // The statement that marks the old game final ends the guard, so it goes last.
  const markFinal = fin.statements.pop()!;
  await ctx.db.exec([
    sql`UPDATE games SET ends_at = ${at}, submission_closes_at = ${at} WHERE id = ${id} AND ${guard}`,
    ...[...ids].map((pid) => upsertResultSql(id, pid, results.get(pid)!, at, guard)),
    ...fin.statements,
    ...built.statements,
    auditIf(at, 'game.replace', id, { replacement: newId, at, rulesHash: built.hash, commitment: built.commitment, ...note(ctx) }, guard),
    markFinal,
  ]);
  const after = await getGame(ctx, newId);
  if (after?.fleet_seed !== built.seed)
    throw new CliError(
      'GAME_CHANGED',
      `Contacts arrived for ${id} while preparing the replacement; nothing was changed. Run the command again.`,
      EXIT.DIFFERENCES,
    );
  ctx.print(`✔ ${id} finalised with ${fin.ranked.length} ranked player(s). ${newId} (${replacement.name}) is now the current game.`);
  for (const r of fin.ranked.slice(0, 10)) ctx.print(`  ${String(r.rank).padStart(3)}. ${r.callsign.padEnd(12)} ${r.score} pts`);
  return {
    dryRun: false,
    replaced: {
      id,
      endedAt: iso(at),
      players: fin.ranked.length,
      top: fin.ranked.slice(0, 10).map((r) => ({ rank: r.rank, callsign: r.callsign, score: r.score })),
    },
    replacement,
  };
}

interface FinaliseRow {
  player_id: number;
  callsign: string;
  score: number;
  machines_destroyed: number;
  hits: number;
  qsos_to_final_score: number | null;
  last_scoring_at: number | null;
  shots_json: string | null;
}

/**
 * The statements that finalise a game from its ranked rows, mirroring the Worker's finalise step
 * (services/games.ts, services/summary.ts, ADR-0023): final ranks and display callsigns, the
 * completion and fleet reveal, the month in numbers, clearing the shot records, and the audit entry.
 * Every statement runs only while `guard` holds. Used by `game finalise` and `game replace`.
 */
function finaliseStatements(
  ctx: Ctx,
  id: string,
  rules: GameRules,
  rows: FinaliseRow[],
  fleet: FleetMachine[],
  guard: Statement,
  auditDetails: Record<string, unknown>,
): { statements: Statement[]; ranked: (FinaliseRow & { rank: number })[] } {
  const ranked = rankResults(
    rows.map((r) => ({ ...r, machinesDestroyed: r.machines_destroyed, qsosToFinalScore: r.qsos_to_final_score, lastScoringAt: r.last_scoring_at })),
    (a, b) => (a.callsign < b.callsign ? -1 : 1),
  );
  const summaryRows = rows.map((r) => ({ playerId: r.player_id, score: r.score, shots: parseShotRecord(r.shots_json) }));
  const summary = summariseMonth(summaryRows, fleet, rules, rules.revealFleetOnCompletion);
  const certificates = JSON.stringify(
    Object.fromEntries(summaryRows.flatMap((r) => (r.shots ? [[String(r.playerId), certificateRecord(r.shots, fleet)]] : []))),
  );
  return {
    ranked,
    statements: [
      sql`UPDATE game_results SET final_rank = NULL, display_callsign = (SELECT callsign FROM players WHERE players.id = game_results.player_id) WHERE game_id = ${id} AND ${guard}`,
      ...ranked.map((r) => sql`UPDATE game_results SET final_rank = ${r.rank} WHERE game_id = ${id} AND player_id = ${r.player_id} AND ${guard}`),
      // The summary is written before the game is marked final, while the guard still holds.
      sql`INSERT OR IGNORE INTO game_summaries (game_id, summary_json, engine_version, created_at) SELECT ${id}, ${JSON.stringify(summary)}, ${ENGINE_VERSION}, ${ctx.now} WHERE ${guard}`,
      // Certificate records (spec 016, ADR-0026), from the shot records before they are cleared.
      sql`UPDATE game_results SET certificate_json = json_extract(${certificates}, '$."' || player_id || '"') WHERE game_id = ${id} AND final_rank IS NOT NULL AND certificate_json IS NULL AND ${guard}`,
      sql`UPDATE game_results SET shots_json = NULL WHERE game_id = ${id} AND ${guard}`,
      auditIf(ctx.now, 'game.finalise', id, { players: ranked.length, ...auditDetails }, guard),
      sql`UPDATE games SET finalised_at = ${ctx.now}, fleet_revealed = ${rules.revealFleetOnCompletion ? 1 : 0} WHERE id = ${id} AND finalised_at IS NULL AND ${guard}`,
    ],
  };
}

async function finaliseGame(ctx: Ctx, id: string): Promise<unknown> {
  const g = await requireGame(ctx, id);
  if (g.finalised_at !== null) {
    ctx.print(`${id} is already completed (finalised ${iso(g.finalised_at)}); nothing changed.`);
    return { changed: false };
  }
  const early = ctx.now < g.submission_closes_at;
  if (early && ctx.args.flags['allow-early'] !== true)
    refuse('SUBMISSION_WINDOW_OPEN', `Submissions for ${id} are open until ${iso(g.submission_closes_at)}. Use --allow-early to finalise anyway.`);
  const rep = await verifyGame(ctx, g);
  if (!rep.verified) {
    printVerify(ctx, rep);
    ctx.exitCode = EXIT.DIFFERENCES;
    ctx.print('✖ Not finalised: stored results differ from the replay. Run "game rebuild" first, then retry.');
    return { changed: false, verify: rep };
  }
  ctx.warn(
    `${targetLine(ctx.target)}\nFinalising ${id} freezes its standings permanently${early ? ' and STOPS ACCEPTING IMPORTS before the submission window closes' : ''}.`,
  );
  await confirmTyped(ctx.args, id, `Finalise ${id}?`);
  const rows = await ctx.db.query<FinaliseRow>(
    sql`SELECT r.player_id, p.callsign, r.score, r.machines_destroyed, r.hits, r.qsos_to_final_score, r.last_scoring_at, r.shots_json
          FROM game_results r JOIN players p ON p.id = r.player_id
         WHERE r.game_id = ${id} AND r.eligible_qsos > 0 AND p.status = 'active'`,
  );
  const rules = JSON.parse(g.rules_json) as GameRules;
  const open = sql`(SELECT finalised_at FROM games WHERE id = ${id}) IS NULL`;
  const { statements, ranked } = finaliseStatements(ctx, id, rules, rows, await loadFleet(ctx, id), open, { early, ...note(ctx) });
  await ctx.db.exec(statements);
  ctx.print(`✔ ${id} finalised with ${ranked.length} ranked player(s).${rules.revealFleetOnCompletion ? ' The fleet is now revealed.' : ''}`);
  for (const r of ranked.slice(0, 10)) ctx.print(`  ${String(r.rank).padStart(3)}. ${r.callsign.padEnd(12)} ${r.score} pts`);
  return { changed: true, players: ranked.length, early, top: ranked.slice(0, 10).map((r) => ({ rank: r.rank, callsign: r.callsign, score: r.score })) };
}

/** Prints a player's consumed QSO sequence with each engine outcome. */
async function dispute(ctx: Ctx, id: string, call: string): Promise<unknown> {
  const g = await requireGame(ctx, id);
  const p = await findPlayer(ctx, call);
  const rules = JSON.parse(g.rules_json) as GameRules;
  const [fleetRows, qsoRows, storedRows] = await ctx.db.queryMany([
    fleetSql(id),
    isMonthWide(rules) ? qsosSql(id) : qsosSql(id, p.id),
    sql`SELECT * FROM game_results WHERE game_id = ${id} AND player_id = ${p.id}`,
  ]);
  const fleet = fleetFromRows(fleetRows!);
  const all = groupQsos(qsoRows!);
  const qsos = all.get(p.id) ?? [];
  const r = (await computeMonth(ctx, g, rules, fleet, all, [p.id])).get(p.id)!;
  const stored = storedRows![0] ?? null;
  const revealCells = g.fleet_revealed === 1 || ctx.args.flags['show-fleet'] === true;
  const rows = r.outcomes.map((o) => ({
    '#': o.index,
    time: iso(o.qsoAt),
    worked: o.workedCallsign,
    band: o.band,
    locator: o.locator ?? '',
    outcome: o.kind,
    cell: revealCells || o.kind === 'shot_hit' || o.kind === 'shot_miss' ? (o.cell ?? '') : '',
    points: o.points,
    destroyed: o.destroyedOrdinal !== undefined ? (fleet.find((m) => m.ordinal === o.destroyedOrdinal)?.name ?? o.destroyedOrdinal) : '',
  }));
  ctx.print(
    `Dispute record for ${call} in ${id} (${gameState(g, ctx.now)}). Allowance ${rules.qsoAllowance}; ${qsos.length} stored QSO(s), ${r.eligibleQsos} eligible, ${r.consumedQsos} consumed.`,
  );
  ctx.print('This is a replay of the logged data the player submitted. War Machines does not and cannot verify that any contact took place on the air.');
  if (qsos.length === 0 && stored && g.finalised_at !== null)
    ctx.print('No raw QSOs are retained for this player/game (retention or deletion); only the final standing below remains.');
  ctx.print(table(rows));
  ctx.print(
    `Recomputed: score ${r.score}, hits ${r.hits}, destroyed ${r.machinesDestroyed}, unique shots ${r.uniqueShots}, duplicates ${r.duplicateSquareContacts}, missing locator ${r.missingLocator}, off board ${r.outOfBoard}.`,
  );
  if (stored)
    ctx.print(
      `Stored:     score ${stored.score}, hits ${stored.hits}, destroyed ${stored.machines_destroyed}${stored.final_rank !== null ? `, final rank ${stored.final_rank}` : ''}.`,
    );
  if (stored && qsos.length > 0 && (stored.score !== r.score || stored.hits !== r.hits)) {
    ctx.print('✖ Stored result differs from the replay; investigate with "game verify".');
    ctx.exitCode = EXIT.DIFFERENCES;
  }
  return { game: id, callsign: call, outcomes: r.outcomes, recomputed: { ...r, outcomes: undefined, shots: undefined }, stored };
}

// ---------------------------------------------------------------------------------------------
// Contacts: organiser corrections (ADR-0024). Players can only add contacts, so a wrong log is put
// right here: remove the bad contacts, then the player (or "game load") sends the right ones.

interface QsoRow {
  id: number;
  worked_callsign: string;
  qso_at: number;
  band: string;
  mode: string;
  locator: string | null;
  received_at: number | null;
}

export function parseIdsArg(input: unknown): number[] {
  if (typeof input !== 'string' || !/^\d+(,\d+)*$/.test(input)) usage('--ids must be a comma-separated list of contact ids, as "qso list" shows them.');
  const ids = [...new Set((input as string).split(',').map(Number))];
  if (ids.length > 500) usage('--ids takes at most 500 ids.');
  return ids;
}

async function playerQsos(ctx: Ctx, playerId: number, gameId: string): Promise<QsoRow[]> {
  return ctx.db.query<QsoRow>(
    sql`SELECT id, worked_callsign, qso_at, band, mode, locator, received_at FROM qsos WHERE player_id = ${playerId} AND game_id = ${gameId} ORDER BY qso_at, id`,
  );
}

async function cmdQso(ctx: Ctx, sub: string | undefined, rest: string[]): Promise<unknown> {
  switch (sub) {
    case 'list': {
      const call = parseCallsignArg(rest[0]);
      const id = parseGameIdArg(rest[1]);
      const p = await findPlayer(ctx, call);
      await requireGame(ctx, id);
      const rows = await playerQsos(ctx, p.id, id);
      ctx.print(`${rows.length} stored contact(s) for ${call} in ${id}:`);
      ctx.print(
        table(
          rows.map((r) => ({
            id: r.id,
            time: iso(r.qso_at),
            worked: r.worked_callsign,
            band: r.band,
            mode: r.mode,
            locator: r.locator ?? '',
            received: r.received_at === null ? '' : iso(r.received_at),
          })),
        ),
      );
      return { callsign: call, game: id, qsos: rows };
    }
    case 'remove':
      return removeQsos(ctx, parseCallsignArg(rest[0]), parseGameIdArg(rest[1]));
    default:
      return usage('qso list <CALL> <YYYY-MM> | remove <CALL> <YYYY-MM> [--ids 12,15]');
  }
}

async function removeQsos(ctx: Ctx, call: string, id: string): Promise<unknown> {
  const p = await findPlayer(ctx, call);
  const g = await requireGame(ctx, id);
  if (g.finalised_at !== null) refuse('GAME_COMPLETED', `${id} is completed; its contacts and final standings are never changed.`);
  const stored = await playerQsos(ctx, p.id, id);
  let targets = stored;
  if (ctx.args.flags.ids !== undefined) {
    const wanted = parseIdsArg(ctx.args.flags.ids);
    const byId = new Map(stored.map((r) => [r.id, r]));
    const unknown = wanted.filter((w) => !byId.has(w));
    if (unknown.length) refuse('QSO_NOT_FOUND', `Not contacts of ${call} in ${id}: ${unknown.join(', ')}. Run "qso list ${call} ${id}" to see their ids.`);
    targets = wanted.map((w) => byId.get(w)!);
  }
  if (targets.length === 0) {
    ctx.print(`${call} has no stored contacts in ${id}; nothing to remove.`);
    return { callsign: call, game: id, removed: 0 };
  }
  const all = targets.length === stored.length;
  ctx.warn(
    `${targetLine(ctx.target)}\nRemoving ${all ? 'all ' : ''}${targets.length} of ${call}'s ${stored.length} contact(s) in ${id}. ` +
      `Every result in ${id} is then recomputed. This cannot be undone (except by restoring a backup); the player can upload the correct contacts afterwards.`,
  );
  await confirmTyped(ctx.args, call, `Remove ${targets.length} contact(s) of ${call} in ${id}?`);
  const ids = targets.map((t) => t.id);
  await ctx.db.exec([
    sql`DELETE FROM qsos WHERE player_id = ${p.id} AND game_id = ${id} AND id IN (${ids})`,
    audit(ctx.now, 'qso.removed', id, { callsign: call, removed: ids.length, ids: all ? 'all' : ids, ...note(ctx) }),
  ]);
  try {
    const { players } = await recomputeResults(ctx, g, () => []);
    ctx.print(`✔ Removed ${ids.length} contact(s) of ${call} in ${id} and recomputed ${players} result(s).`);
  } catch (e) {
    ctx.warn(`The contacts were removed, but recomputing ${id} failed: run "game rebuild ${id}".`);
    throw e;
  }
  return { callsign: call, game: id, removed: ids.length, ids };
}

// ---------------------------------------------------------------------------------------------
// Retention and audit

async function cmdRetention(ctx: Ctx, sub: string | undefined): Promise<unknown> {
  if (sub !== 'apply') return usage('retention apply [--yes]');
  const months = await effectiveRetentionMonths(ctx);
  const cutoff = monthWindow(addMonths(monthIdOf(ctx.now), -months))!.start;
  const sessionCutoff = ctx.now - 7 * SECONDS_PER_DAY;
  const auditCutoff = ctx.now - AUDIT_RETENTION_DAYS * SECONDS_PER_DAY;
  const counts = await ctx.db.first<{ qsos: number; sessions: number; rate: number; codes: number; audits: number }>(
    sql`SELECT (SELECT COUNT(*) FROM qsos q JOIN games g ON g.id = q.game_id WHERE g.finalised_at IS NOT NULL AND g.ends_at <= ${cutoff}) AS qsos,
               (SELECT COUNT(*) FROM sessions WHERE expires_at < ${sessionCutoff} OR (revoked_at IS NOT NULL AND revoked_at < ${sessionCutoff})) AS sessions,
               (SELECT COUNT(*) FROM rate_limits WHERE window_start < ${ctx.now - SECONDS_PER_DAY}) AS rate,
               (SELECT COUNT(*) FROM credentials WHERE kind = 'recovery_code' AND revoked_at IS NULL AND used_at IS NULL AND expires_at < ${ctx.now}) AS codes,
               (SELECT COUNT(*) FROM audit_log WHERE at < ${auditCutoff} AND action NOT IN ('game.set_modes', 'game.set_locator_rule')) AS audits`,
  );
  ctx.print(`Retention: raw QSOs of completed games that ended before ${iso(cutoff)} (${months} months) are deleted; final standings are kept.`);
  ctx.print(
    `Would remove: ${counts?.qsos ?? 0} QSO(s), ${counts?.sessions ?? 0} old session(s), ${counts?.rate ?? 0} rate-limit bucket(s), ${counts?.audits ?? 0} audit entries older than ${AUDIT_RETENTION_DAYS} days; expire ${counts?.codes ?? 0} recovery code(s).`,
  );
  if ((counts?.qsos ?? 0) > 0) {
    ctx.warn(`${targetLine(ctx.target)}\nAffected completed games become "not replayable" for disputes (ADR-0013).`);
    await confirmYes(ctx.args, 'Apply retention now?');
  }
  await ctx.db.exec([
    sql`DELETE FROM sessions WHERE expires_at < ${sessionCutoff} OR (revoked_at IS NOT NULL AND revoked_at < ${sessionCutoff})`,
    sql`DELETE FROM rate_limits WHERE window_start < ${ctx.now - SECONDS_PER_DAY}`,
    sql`UPDATE credentials SET revoked_at = ${ctx.now} WHERE kind = 'recovery_code' AND revoked_at IS NULL AND used_at IS NULL AND expires_at < ${ctx.now}`,
    // ADR-0031: the two rule-change actions stay, they are a month's public rule history.
    sql`DELETE FROM audit_log WHERE at < ${auditCutoff} AND action NOT IN ('game.set_modes', 'game.set_locator_rule')`,
  ]);
  let qsosDeleted = 0;
  for (;;) {
    const { changes } = await ctx.db.run(
      sql`DELETE FROM qsos WHERE id IN (SELECT q.id FROM qsos q JOIN games g ON g.id = q.game_id WHERE g.finalised_at IS NOT NULL AND g.ends_at <= ${cutoff} LIMIT 2000)`,
    );
    qsosDeleted += changes;
    if (changes === 0) break;
  }
  const summary = {
    cutoff: iso(cutoff),
    months,
    qsosDeleted,
    sessionsDeleted: counts?.sessions ?? 0,
    rateLimitsDeleted: counts?.rate ?? 0,
    recoveryCodesExpired: counts?.codes ?? 0,
    auditEntriesDeleted: counts?.audits ?? 0,
  };
  await ctx.db.exec([audit(ctx.now, 'retention.applied', null, summary)]);
  ctx.print(`✔ Retention applied: ${qsosDeleted} QSO(s) deleted.`);
  return summary;
}

async function cmdAudit(ctx: Ctx, sub: string | undefined): Promise<unknown> {
  if (sub !== 'list') return usage('audit list [--limit N] [--action <prefix>] [--actor <actor>]');
  const limit = intFlag(ctx, 'limit', 50, 1, 5000);
  const action = typeof ctx.args.flags.action === 'string' ? `${ctx.args.flags.action}%` : '%';
  const actor = typeof ctx.args.flags.actor === 'string' ? ctx.args.flags.actor : null;
  const rows = await ctx.db.query<{ id: number; at: number; actor: string; action: string; subject: string | null; details_json: string }>(
    sql`SELECT id, at, actor, action, subject, details_json FROM audit_log WHERE action LIKE ${action} AND (${actor} IS NULL OR actor = ${actor}) ORDER BY at DESC, id DESC LIMIT ${limit}`,
  );
  ctx.print(
    table(rows.map((r) => ({ id: r.id, at: iso(r.at), actor: r.actor, action: r.action, subject: r.subject ?? '', details: r.details_json.slice(0, 120) }))),
  );
  return rows.map((r) => ({ ...r, details: JSON.parse(r.details_json) as unknown }));
}

// ---------------------------------------------------------------------------------------------
// Entry point

export const HELP = `War Machines organiser tool

Usage: npm run admin -- <group> <command> [args] [--env local|remote] [--json] [--yes] [--confirm <value>] [--note <text>]

  status
  player list [--status S] [--search T] [--handicapped] [--organisers] | show <CALL> | suspend <CALL> | unsuspend <CALL> | delete <CALL>
         | handicap <CALL> fog|thick|none
  organiser list | add <CALL> | remove <CALL>  (who can use the organiser area on the website)
  alias add <CALL> <ALIAS> | revoke <ALIAS> | list
  allowlist add <CALL>... [--note T] | remove <CALL>... | list
  registration mode <open|allowlist|closed>
  leaderboard visibility <public|members>
  settings get [key] | set <key> <json|@file.json> | set-logo <file.png|.jpg|.webp> | clear-logo
  recovery issue <CALL>
  sessions revoke <CALL>
  game list | inspect <YYYY-MM> [--show-fleet] | prepare [YYYY-MM] [--region uk-europe-v1] [--fleet light-12] [--hit-mode individual|shared|team] [--armour 1-5] [--hide-fleet] [--fog [thick]] [--upload-within 24] [--modes FT8,CW] [--bands 20m,40m] | regenerate <YYYY-MM> | set-modes <YYYY-MM> <all|FT8,FT4,...>
       require-locator <YYYY-MM> <yes|no> | set-bands <YYYY-MM> <all|20m,40m,...> (before the month starts)
       finalise <YYYY-MM> [--allow-early] | rebuild <YYYY-MM> | verify <YYYY-MM>|--all | dispute <YYYY-MM> <CALL>
       replace <YYYY-MM|YYYY-MMb> [same options as prepare] [--dry-run]  (end the running game now; a new one runs to the month end)
       load <YYYY-MM> <club.csv|log.adi|dir> [--merge FROM=TO,...] [--dry-run]  (organiser upload on members' behalf)
  qso list <CALL> <YYYY-MM> | remove <CALL> <YYYY-MM> [--ids 12,15]  (correct a member's log; members can only add)
  retention apply [--yes]
  audit list [--limit N] [--action prefix] [--actor A]

Organisers can read every --note on the website, and they also play: never put a machine's position in one.

See docs/OPERATIONS.md for the full runbook.`;

export interface AdminResult {
  exitCode: number;
  data?: unknown;
  error?: { code: string; message: string };
}

/** Runs one admin command. Importable for tests; the CLI wrapper below handles process exit. */
export async function main(argv: string[]): Promise<AdminResult> {
  const args = parseArgs(argv);
  const json = args.flags.json === true;
  const [group, sub, ...rest] = args._;
  let command = [group, sub].filter(Boolean).join(' ');
  if (!group || group === 'help' || args.flags.help === true) {
    console.log(HELP);
    return { exitCode: group ? EXIT.OK : EXIT.USAGE };
  }
  let target: TargetInfo | undefined;
  let db: D1 | undefined;
  try {
    const resolved = resolveTarget(args);
    db = resolved.db;
    target = resolved.target;
    const ctx: Ctx = {
      db: resolved.db,
      args,
      target,
      json,
      now: nowSeconds(),
      print: (t = '') => {
        if (!json) console.log(t);
      },
      warn: (t) => console.error(t),
      exitCode: EXIT.OK,
    };
    console.error(targetLine(target));
    let data: unknown;
    switch (group) {
      case 'status':
        data = await cmdStatus(ctx);
        command = 'status';
        break;
      case 'player':
        data = await cmdPlayer(ctx, sub, rest);
        break;
      case 'organiser':
        data = await cmdOrganiser(ctx, sub, rest);
        break;
      case 'alias':
        data = await cmdAlias(ctx, sub, rest);
        break;
      case 'allowlist':
        data = await cmdAllowlist(ctx, sub, rest);
        break;
      case 'registration':
        if (sub !== 'mode' || !rest[0]) usage('registration mode <open|allowlist|closed>');
        data = await setSetting(ctx, 'registration.mode', rest[0]);
        break;
      case 'leaderboard':
        if (sub !== 'visibility' || !rest[0]) usage('leaderboard visibility <public|members>');
        data = await setSetting(ctx, 'leaderboard.visibility', rest[0]);
        break;
      case 'settings':
        data = await cmdSettings(ctx, sub, rest);
        break;
      case 'recovery':
        data = await cmdRecovery(ctx, sub, rest);
        break;
      case 'sessions':
        data = await cmdSessions(ctx, sub, rest);
        break;
      case 'game':
        data = await cmdGame(ctx, sub, rest);
        break;
      case 'qso':
        data = await cmdQso(ctx, sub, rest);
        break;
      case 'retention':
        data = await cmdRetention(ctx, sub);
        break;
      case 'audit':
        data = await cmdAudit(ctx, sub);
        break;
      default:
        usage(`Unknown command "${group}". Run "npm run admin -- help".`);
    }
    if (json) console.log(JSON.stringify({ ok: ctx.exitCode === EXIT.OK, command, target, data }, null, 2));
    return { exitCode: ctx.exitCode, data };
  } catch (e) {
    const err = describeError(e);
    if (json) console.log(JSON.stringify({ ok: false, command, target: target ?? null, error: { code: err.code, message: err.message } }, null, 2));
    else console.error(`✖ ${err.code}: ${err.message}`);
    return { exitCode: err.exitCode, error: { code: err.code, message: err.message } };
  } finally {
    // The local database stays open through Wrangler's platform proxy until closed (spec 011).
    await db?.close();
  }
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (r) => process.exit(r.exitCode),
    (e: unknown) => {
      console.error(e);
      process.exit(EXIT.WRANGLER);
    },
  );
}
