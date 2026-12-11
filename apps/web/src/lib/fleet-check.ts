/**
 * The fleet check (spec 006, shown as a moment by spec 014 and on certificates by spec 016): the
 * browser rebuilds the fleet from the revealed seed and checks it against the commitment published
 * when the battle started, without trusting the server's word for it.
 */
import { computeFleetCommitment, generateFleet } from '@war-machines/game-engine';
import type { FleetRevealResponse, GameDetail } from '@war-machines/shared';
import { withMask } from './rules.js';

export type FleetCheckResult = { ok: true } | { ok: false; reason: string };

export async function checkFleet(game: Pick<GameDetail, 'rules' | 'fleetCommitment'>, fleet: FleetRevealResponse): Promise<FleetCheckResult> {
  try {
    const regenerated = generateFleet(fleet.seed, withMask(game.rules));
    const same = JSON.stringify(regenerated.map((m) => m.cells)) === JSON.stringify(fleet.machines.map((m) => m.cells));
    if (!same) return { ok: false, reason: 'the fleet rebuilt from the revealed seed is not the fleet that was published.' };
    if ((await computeFleetCommitment(fleet.seed, regenerated)) !== game.fleetCommitment)
      return { ok: false, reason: 'the revealed fleet does not match the commitment published when the month started.' };
    return { ok: true };
  } catch {
    return { ok: false, reason: 'this browser could not run the check.' };
  }
}
