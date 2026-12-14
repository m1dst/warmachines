/**
 * Game rules: defaults, presets and validation. Every game stores an immutable snapshot
 * (ADR-0006). Fleet sizes and scoring are provisional and fully configurable.
 */
import { canonicalJson, normalizeBand, sha256Hex, type GameRules, type MachineSpec } from '@war-machines/shared';
import defaultMask from './defaults/central-europe-v1.mask.json' with { type: 'json' };
import { CENTRAL_EUROPE_REGION, RegionError, validateMask, validateRegion } from './region.js';
import { ENGINE_VERSION, RULES_VERSION } from './version.js';

export class RulesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RulesError';
  }
}

export const FLEET_PRESETS: Readonly<Record<string, MachineSpec[]>> = {
  /** Initial provisional fleet from the master spec: 14 cells. */
  'standard-14': [
    { type: 'tank', name: 'Tank', length: 2 },
    { type: 'artillery', name: 'Artillery Battery', length: 2 },
    { type: 'fighter', name: 'Fighter Squadron', length: 3 },
    { type: 'missile', name: 'Missile Launcher', length: 3 },
    { type: 'command', name: 'Command Vehicle', length: 4 },
  ],
  /** Earlier research fleet: 17 cells, found very hard to clear. */
  'classic-17': [
    { type: 'tank', name: 'Tank', length: 2 },
    { type: 'artillery', name: 'Artillery Battery', length: 3 },
    { type: 'fighter', name: 'Fighter Squadron', length: 3 },
    { type: 'missile', name: 'Missile Launcher', length: 4 },
    { type: 'command', name: 'Command Vehicle', length: 5 },
  ],
  /** Easier variant for small clubs / low activity: 12 cells. */
  'light-12': [
    { type: 'tank', name: 'Tank', length: 2 },
    { type: 'artillery', name: 'Artillery Battery', length: 2 },
    { type: 'fighter', name: 'Fighter Squadron', length: 2 },
    { type: 'missile', name: 'Missile Launcher', length: 3 },
    { type: 'command', name: 'Command Vehicle', length: 3 },
  ],
  /** Very easy variant: 10 cells. */
  'skirmish-10': [
    { type: 'tank', name: 'Tank', length: 2 },
    { type: 'artillery', name: 'Artillery Battery', length: 2 },
    { type: 'fighter', name: 'Fighter Squadron', length: 2 },
    { type: 'missile', name: 'Missile Launcher', length: 2 },
    { type: 'command', name: 'Command Vehicle', length: 2 },
  ],
};

export const DEFAULT_MASK = defaultMask as GameRules['mask'];

export const DEFAULT_RULES: GameRules = Object.freeze({
  rulesVersion: RULES_VERSION,
  engineVersion: ENGINE_VERSION,
  qsoAllowance: 250,
  modes: 'all',
  locatorRequired: true,
  fleet: FLEET_PRESETS['standard-14']!,
  scoring: { hitPoints: 1, destroyBonus: 5 },
  placement: { noTouch: false },
  submissionGraceDays: 3,
  revealFleetOnCompletion: true,
  region: CENTRAL_EUROPE_REGION,
  mask: DEFAULT_MASK,
}) as GameRules;

const MACHINE_TYPE_RE = /^[a-z][a-z0-9-]{0,31}$/;

/** Validates a rules object; throws RulesError with a human-readable message. */
export function validateRules(rules: GameRules): void {
  if (typeof rules !== 'object' || rules === null) throw new RulesError('Rules must be an object');
  if (!/^\d+\.\d+\.\d+$/.test(rules.rulesVersion ?? '')) throw new RulesError('rulesVersion must be semver');
  if (!/^\d+\.\d+\.\d+$/.test(rules.engineVersion ?? '')) throw new RulesError('engineVersion must be semver');
  if (rules.engineVersion.split('.')[0] !== ENGINE_VERSION.split('.')[0])
    throw new RulesError(`Engine major version ${rules.engineVersion} is not supported by engine ${ENGINE_VERSION}`);
  if (!Number.isInteger(rules.qsoAllowance) || rules.qsoAllowance < 1 || rules.qsoAllowance > 5000)
    throw new RulesError('qsoAllowance must be an integer 1–5000');
  if (rules.modes !== undefined && rules.modes !== 'all') {
    if (!Array.isArray(rules.modes) || rules.modes.length < 1 || rules.modes.length > 200)
      throw new RulesError('modes must be "all" or a list of 1 to 200 modes');
    for (const m of rules.modes)
      if (typeof m !== 'string' || !/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(m))
        throw new RulesError(`Invalid mode "${String(m)}" (use upper-case ADIF modes such as FT8, SSB, CW)`);
    if (new Set(rules.modes).size !== rules.modes.length) throw new RulesError('modes must not repeat');
  }
  if (rules.modeChoice !== undefined) {
    // Spec 019: what the organiser chose (group tokens and named modes). Its groups' members are in
    // `modes` as they were when the rules were written; they are deliberately not checked against
    // radio-kit, which may have changed since.
    const choice = rules.modeChoice;
    if (!Array.isArray(rules.modes)) throw new RulesError('modeChoice needs a list of modes');
    if (!Array.isArray(choice) || choice.length < 1 || choice.length > 32) throw new RulesError('modeChoice must be a list of 1 to 32 groups and modes');
    for (const c of choice)
      if (typeof c !== 'string' || (c !== 'phone' && c !== 'digital' && !/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(c)))
        throw new RulesError(`Invalid modeChoice entry "${String(c)}" (use the groups phone and digital, or upper-case ADIF modes)`);
    if (new Set(choice).size !== choice.length) throw new RulesError('modeChoice must not repeat');
    if (!choice.some((c) => c === 'phone' || c === 'digital')) throw new RulesError('modeChoice must name the group phone or digital');
    for (const c of choice)
      if (c !== 'phone' && c !== 'digital' && !rules.modes.includes(c)) throw new RulesError(`modeChoice names ${c}, which is not in modes`);
  }
  if (rules.locatorRequired !== undefined && typeof rules.locatorRequired !== 'boolean') throw new RulesError('locatorRequired must be boolean');
  if (rules.bands !== undefined && rules.bands !== 'all') {
    if (!Array.isArray(rules.bands) || rules.bands.length < 1) throw new RulesError('bands must be "all" or a list of bands');
    for (const b of rules.bands)
      if (typeof b !== 'string' || normalizeBand(b) !== b) throw new RulesError(`Unknown band "${String(b)}" (use ADIF bands such as 20m, 40m, 2m, 70cm)`);
    if (new Set(rules.bands).size !== rules.bands.length) throw new RulesError('bands must not repeat');
  }
  if (rules.hitMode !== undefined && rules.hitMode !== 'individual' && rules.hitMode !== 'shared' && rules.hitMode !== 'team')
    throw new RulesError('hitMode must be "individual", "shared" or "team"');
  if (rules.armour !== undefined && (!Number.isInteger(rules.armour) || rules.armour < 1 || rules.armour > 5))
    throw new RulesError('armour must be an integer 1–5');
  if ((rules.armour ?? 1) > 1 && rules.hitMode === 'shared')
    throw new RulesError('armour above 1 cannot be used with hitMode "shared" (use "team" for hits from several players)');
  if (rules.hideFleet !== undefined && typeof rules.hideFleet !== 'boolean') throw new RulesError('hideFleet must be boolean');
  if (rules.fog !== undefined && rules.fog !== 'fog' && rules.fog !== 'thick') throw new RulesError('fog must be "fog" or "thick"');
  if (rules.uploadWithinHours !== undefined && (!Number.isInteger(rules.uploadWithinHours) || rules.uploadWithinHours < 1 || rules.uploadWithinHours > 720))
    throw new RulesError('uploadWithinHours must be a whole number of hours, 1–720');
  if (!Array.isArray(rules.fleet) || rules.fleet.length < 1 || rules.fleet.length > 12) throw new RulesError('fleet must contain 1–12 machines');
  const types = new Set<string>();
  for (const m of rules.fleet) {
    if (!MACHINE_TYPE_RE.test(m.type ?? '')) throw new RulesError(`Invalid machine type "${m.type}"`);
    if (types.has(m.type)) throw new RulesError(`Duplicate machine type "${m.type}"`);
    types.add(m.type);
    if (typeof m.name !== 'string' || m.name.length < 1 || m.name.length > 40) throw new RulesError('Machine name must be 1–40 chars');
    if (!Number.isInteger(m.length) || m.length < 1 || m.length > 10) throw new RulesError('Machine length must be 1–10');
  }
  const s = rules.scoring;
  if (!s || !Number.isInteger(s.hitPoints) || s.hitPoints < 0 || s.hitPoints > 100) throw new RulesError('scoring.hitPoints must be 0–100');
  if (!Number.isInteger(s.destroyBonus) || s.destroyBonus < 0 || s.destroyBonus > 1000) throw new RulesError('scoring.destroyBonus must be 0–1000');
  if (typeof rules.placement?.noTouch !== 'boolean') throw new RulesError('placement.noTouch must be boolean');
  if (!Number.isInteger(rules.submissionGraceDays) || rules.submissionGraceDays < 0 || rules.submissionGraceDays > 28)
    throw new RulesError('submissionGraceDays must be 0–28');
  if (typeof rules.revealFleetOnCompletion !== 'boolean') throw new RulesError('revealFleetOnCompletion must be boolean');
  try {
    validateRegion(rules.region);
    validateMask(rules.mask, rules.region);
  } catch (e) {
    if (e instanceof RegionError) throw new RulesError(e.message);
    throw e;
  }
}

export async function rulesHash(rules: GameRules): Promise<string> {
  return sha256Hex(canonicalJson(rules));
}

export function totalFleetCells(rules: GameRules): number {
  return rules.fleet.reduce((a, m) => a + m.length, 0);
}
