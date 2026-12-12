/**
 * Battle certificates (spec 016, ADR-0026). A certificate is built from the final standings, the
 * stored month in numbers and the player's certificate record, which is written when the battle is
 * finalised (or once, here, for battles finalised before records existed). No replay on a normal
 * request. What may be shown is decided here (research R3): never a worked station, and for a
 * battle whose fleet was not revealed no board and no square.
 */
import type { Achievement, CertificateBoard, CertificateDetails, CertificateResponse, GameRules } from '@war-machines/shared';
import { certificateNumber, certificatePath, crockford32, gameDisplayName, isoUtc, medalFor } from '@war-machines/shared';
import { cellSquare, certificateRecord, parseCertificateRecord, shotRecord, type CertificateRecord, type FleetMachine } from '@war-machines/game-engine';
import { ApiError } from '../http/errors.js';
import type { RequestContext } from '../http/router.js';
import { loadFleet, loadRulesChanges, toDetail, type GameRow } from './games.js';
import { playerView, scoringContext } from './results.js';
import { loadSummary } from './summary.js';
import type { StandingsEntry } from '../routes/games.js';

const DELETED_PLAYER = 'Deleted player';

type Entry = StandingsEntry;

/** One player's certificate for a finalised battle. `entries`: the battle's final standings. */
export async function loadCertificate(c: RequestContext, g: GameRow, callsign: string, entries: readonly Entry[]): Promise<CertificateResponse> {
  const wanted = callsign.toUpperCase();
  const entry = entries.find((e) => e.callsign !== DELETED_PLAYER && e.callsign.toUpperCase() === wanted);
  // Final standings always carry a rank; an unranked (live) entry has no certificate.
  if (!entry || entry.rank === null) throw new ApiError('NOT_FOUND', `No certificate for ${callsign} in ${gameDisplayName(g.id)}.`);

  const db = c.env.DB;
  const rules = JSON.parse(g.rules_json) as GameRules;
  const fleet = await loadFleet(db, g.id);
  const record = await loadRecord(c, g, entry, fleet);
  const summary = await loadSummary(db, g, fleet, c.now);
  const revealed = g.fleet_revealed === 1;
  const codes = await numberCodes(c.env.INSTALLATION_ID ?? 'local', g.id, entries);

  return {
    number: certificateNumber(g.id, codes.get(entry.playerId)!),
    path: certificatePath(g.id, entry.callsign),
    game: toDetail(g, c.now, await loadRulesChanges(db, g)),
    callsign: entry.callsign,
    rank: entry.rank,
    operators: entries.length,
    tied: entries.some((e) => e.rank === entry.rank && e.playerId !== entry.playerId),
    score: entry.score,
    hits: entry.hits,
    uniqueShots: entry.uniqueShots,
    machinesDestroyed: entry.machinesDestroyed,
    fleetSize: fleet.length,
    qsosToFinalScore: entry.qsosToFinalScore,
    consumedQsos: entry.consumedQsos,
    achievements: entry.achievements as Achievement[],
    medal: medalFor(entry.rank),
    victory: entry.rank === 1,
    fleetDestroyedTogether: summary.fleetDestroyed?.by.includes(entry.callsign) ? { at: summary.fleetDestroyed.at } : null,
    clubAverage: summary.players > 0 ? summary.averageScore : null,
    details: record ? details(record, fleet, rules, revealed) : null,
    handicap: entry.handicap,
  };
}

/**
 * The stored record, or one built now for a battle finalised before records existed. Null when it
 * cannot be built because the player's contacts are no longer kept (retention or deletion).
 */
async function loadRecord(c: RequestContext, g: GameRow, entry: Entry, fleet: readonly FleetMachine[]): Promise<CertificateRecord | null> {
  const db = c.env.DB;
  const row = await db
    .prepare('SELECT certificate_json FROM game_results WHERE game_id = ?1 AND player_id = ?2')
    .bind(g.id, entry.playerId)
    .first<{ certificate_json: string | null }>();
  const stored = parseCertificateRecord(row?.certificate_json);
  if (stored) return stored;

  const kept = await db.prepare('SELECT COUNT(*) AS n FROM qsos WHERE game_id = ?1 AND player_id = ?2').bind(g.id, entry.playerId).first<{ n: number }>();
  if (!kept?.n) return entry.consumedQsos > 0 ? null : certificateRecord({ s: [], d: [] }, fleet);
  const { result } = await playerView(db, await scoringContext(db, g), entry.playerId);
  const built = certificateRecord(shotRecord(result), fleet);
  await db
    .prepare('UPDATE game_results SET certificate_json = ?3 WHERE game_id = ?1 AND player_id = ?2 AND certificate_json IS NULL')
    .bind(g.id, entry.playerId, JSON.stringify(built))
    .run();
  return built;
}

function details(rec: CertificateRecord, fleet: readonly FleetMachine[], rules: GameRules, revealed: boolean): CertificateDetails {
  const machine = (ordinal: number) => fleet.find((m) => m.ordinal === ordinal);
  const destroyed = rec.d.flatMap(([o, at]) => {
    const m = machine(o);
    return m ? [{ type: m.type, name: m.name, at: isoUtc(at) }] : [];
  });
  let bestShot: CertificateDetails['bestShot'] = null;
  if (rec.b) {
    const [at, o, cell] = rec.b;
    const name = o >= 0 ? machine(o)?.name : undefined;
    bestShot = { at: isoUtc(at), ...(name ? { machineName: name } : {}), ...(revealed ? { square: cellSquare(cell, rules.region) } : {}) };
  }
  return { destroyed, bestShot, board: revealed ? board(rec, fleet, rules) : null };
}

/** The player's final board for the certificate picture. Only for revealed fleets. */
function board(rec: CertificateRecord, fleet: readonly FleetMachine[], rules: GameRules): CertificateBoard {
  const { cols, rows } = rules.region;
  const cells: string[] = Array.from({ length: cols * rows }, (_, i) => (rules.mask.cells[i] === '1' ? '.' : '-'));
  for (const i of rec.m) cells[i] = 'o';
  for (const i of rec.h) cells[i] = 'x';
  const done = new Set(rec.d.map(([o]) => o));
  for (const m of fleet) if (done.has(m.ordinal)) for (const i of m.cells) cells[i] = '#';
  return {
    cols,
    rows,
    cells: cells.join(''),
    unfound: fleet.filter((m) => !done.has(m.ordinal)).map((m) => ({ name: m.name, cells: [...m.cells] })),
    firstSquare: cellSquare(0, rules.region),
    lastSquare: cellSquare(cols * rows - 1, rules.region),
  };
}

/**
 * Certificate codes for every ranked player (research R5): 40 bits of SHA-256 of
 * installation:game:player in Crockford base32, lengthened to 12 characters for any code that
 * clashes with another in the same battle, so numbers are stable and unique.
 */
async function numberCodes(installation: string, gameId: string, entries: readonly Entry[]): Promise<Map<number, string>> {
  const digests = await Promise.all(
    entries.map(async (e) => ({
      id: e.playerId,
      bytes: new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${installation}:${gameId}:${e.playerId}`))),
    })),
  );
  const short = digests.map((d) => ({ ...d, code: crockford32(d.bytes, 8) }));
  const count = new Map<string, number>();
  for (const s of short) count.set(s.code, (count.get(s.code) ?? 0) + 1);
  return new Map(short.map((s) => [s.id, count.get(s.code)! > 1 ? crockford32(s.bytes, 12) : s.code]));
}
