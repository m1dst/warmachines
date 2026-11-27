/**
 * Leaderboard ranking (master spec §6): score ↓, machines destroyed ↓, hits ↓,
 * fewer QSOs to reach final score ↑, earlier last-scoring contact ↑. Exact ties share a rank
 * (standard competition ranking 1, 1, 3). Null tie-break keys (zero score) compare equal.
 */
export interface RankKey {
  score: number;
  machinesDestroyed: number;
  hits: number;
  qsosToFinalScore: number | null;
  lastScoringAt: number | null;
}

export function compareRank(a: RankKey, b: RankKey): number {
  return (
    b.score - a.score ||
    b.machinesDestroyed - a.machinesDestroyed ||
    b.hits - a.hits ||
    nullableAsc(a.qsosToFinalScore, b.qsosToFinalScore) ||
    nullableAsc(a.lastScoringAt, b.lastScoringAt)
  );
}

function nullableAsc(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

/**
 * Returns entries sorted by rank with `rank` assigned. Entries that tie keep a stable order
 * by the optional `tieOrder` comparator (e.g. callsign) for display only.
 */
export function rankResults<T extends RankKey>(entries: readonly T[], tieOrder?: (a: T, b: T) => number): (T & { rank: number })[] {
  const sorted = [...entries].sort((a, b) => compareRank(a, b) || (tieOrder ? tieOrder(a, b) : 0));
  const out: (T & { rank: number })[] = [];
  sorted.forEach((e, i) => {
    const prev = out[i - 1];
    const rank = prev && compareRank(prev, e) === 0 ? prev.rank : i + 1;
    out.push({ ...e, rank });
  });
  return out;
}
