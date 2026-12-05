/**
 * Player-facing board projection. Reveals only the player's own shots; a hit cell shows the
 * machine identity only after that machine is destroyed. Unshot machine cells are
 * indistinguishable from any other unplayed cell (constitution principle V). In a shared-hits month
 * (ADR-0016) squares hit by other players are shown as hit, with the claiming player's callsign, and
 * machines destroyed by anyone as destroyed; other players' misses are never shown. Team months
 * (ADR-0021) also list everyone who hit each square (`hitBy`), and armoured months show how many
 * hits a square has taken out of the hits it needs (`damage`).
 */
import type { BoardCell, GameRules } from '@war-machines/shared';
import { isoUtc } from '@war-machines/shared';
import type { FleetMachine } from './fleet.js';
import { cellLabel, cellSquare } from './region.js';
import { armourOf, type PlayerResult, type SharedHits } from './scoring.js';

export function playerBoard(
  result: PlayerResult,
  fleet: readonly FleetMachine[],
  rules: GameRules,
  shared?: { hits: SharedHits; playerId: number; callsignOf: (playerId: number) => string },
): BoardCell[] {
  const { cols, rows } = rules.region;
  const destroyedOrdinals = shared ? new Set(shared.hits.completedBy.keys()) : new Set(result.destroyed.map((d) => d.ordinal));
  const shotByCell = new Map(result.shots.map((s) => [s.cell, s]));
  const byOrdinal = new Map(fleet.map((m) => [m.ordinal, m]));
  const team = shared !== undefined && rules.hitMode === 'team';
  const armour = armourOf(rules);
  const cells: BoardCell[] = [];
  for (let index = 0; index < cols * rows; index++) {
    const base: BoardCell = {
      index,
      label: cellLabel(index, rules.region),
      square: cellSquare(index, rules.region),
      state: 'unplayed',
      blocked: rules.mask.cells[index] !== '1',
    };
    const shot = shotByCell.get(index);
    // Team months: everyone who hit this square, and how far it is from being knocked out.
    const teamHits = team ? shared!.hits.hitsByCell.get(index) : undefined;
    const teamInfo = teamHits
      ? { hitBy: teamHits.map((c) => shared!.callsignOf(c.playerId)), ...(armour > 1 ? { damage: { hits: teamHits.length, needed: armour } } : {}) }
      : {};
    if (!shot) {
      const claim = shared?.hits.claims.get(index);
      if (claim && claim.playerId !== shared!.playerId) {
        const claimInfo = { claimedBy: shared!.callsignOf(claim.playerId), claimedAt: isoUtc(claim.qsoAt), ...teamInfo };
        if (destroyedOrdinals.has(claim.ordinal)) {
          const m = byOrdinal.get(claim.ordinal)!;
          cells.push({ ...base, state: 'destroyed', machineType: m.type, machineName: m.name, ...claimInfo });
        } else {
          cells.push({ ...base, state: 'hit', ...claimInfo });
        }
        continue;
      }
      cells.push(base);
      continue;
    }
    const shotInfo = { shotAt: isoUtc(shot.qsoAt), shotBy: shot.workedCallsign };
    // Individual armoured months: the player's own hits on the square.
    const ownDamage = !team && armour > 1 && shot.hit ? { damage: { hits: shot.hits, needed: armour } } : {};
    if (!shot.hit) {
      cells.push({ ...base, state: 'miss', ...shotInfo });
    } else if (shot.machineOrdinal !== null && destroyedOrdinals.has(shot.machineOrdinal)) {
      const m = byOrdinal.get(shot.machineOrdinal)!;
      cells.push({ ...base, state: 'destroyed', machineType: m.type, machineName: m.name, ...shotInfo, ...ownDamage, ...teamInfo });
    } else {
      cells.push({ ...base, state: 'hit', ...shotInfo, ...ownDamage, ...teamInfo });
    }
  }
  return cells;
}

/** Full revealed board for completed games with a public fleet. */
export function revealedBoard(fleet: readonly FleetMachine[], rules: GameRules): BoardCell[] {
  const byCell = new Map<number, FleetMachine>();
  for (const m of fleet) for (const c of m.cells) byCell.set(c, m);
  const { cols, rows } = rules.region;
  return Array.from({ length: cols * rows }, (_, index) => {
    const m = byCell.get(index);
    return {
      index,
      label: cellLabel(index, rules.region),
      square: cellSquare(index, rules.region),
      state: m ? ('destroyed' as const) : ('unplayed' as const),
      blocked: rules.mask.cells[index] !== '1',
      ...(m ? { machineType: m.type, machineName: m.name } : {}),
    };
  });
}
