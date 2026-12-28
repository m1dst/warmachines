/**
 * Daily cron (`5 0 * * *`, C-22): ensure the current game exists, finalise games whose
 * submission window closed, and apply bounded housekeeping (expired sessions, old rate-limit
 * buckets, QSO and audit retention). Every step is idempotent and small enough for the CPU budget.
 */
import { AUDIT_RETENTION_DAYS, SECONDS_PER_DAY, addMonths, monthIdOf, monthWindow } from '@war-machines/shared';
import type { Env } from './env.js';
import type { RequestContext } from './http/router.js';
import { currentGameRow, maybeFinalise, type GameRow } from './services/games.js';
import { loadSettings } from './services/settings.js';

export async function runScheduled(env: Env, now: number): Promise<Record<string, unknown>> {
  const log = (level: 'info' | 'warn' | 'error', event: string, fields: Record<string, unknown> = {}) =>
    console.log(JSON.stringify({ level, event, source: 'cron', ...fields }));
  const c = { env, now, log, ctx: { waitUntil: () => undefined } } as unknown as RequestContext;
  const summary: Record<string, unknown> = {};
  try {
    // Creates the month's first game when due; afterwards, the game whose window holds now (spec 015).
    const current = await currentGameRow(c);
    summary.currentGame = current?.id ?? null;
    const { results } = await env.DB.prepare('SELECT * FROM games WHERE finalised_at IS NULL AND submission_closes_at <= ?1 ORDER BY id LIMIT 3')
      .bind(now)
      .all<GameRow>();
    const finalised: string[] = [];
    for (const g of results) {
      await maybeFinalise(env.DB, g, now);
      finalised.push(g.id);
    }
    summary.finalised = finalised;

    const settings = await loadSettings(env.DB);
    const cutoffMonth = addMonths(monthIdOf(now), -settings.qsoRetentionMonths);
    const cutoff = monthWindow(cutoffMonth)!.start;
    const housekeeping = await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?1 OR (revoked_at IS NOT NULL AND revoked_at < ?1)').bind(now - 7 * SECONDS_PER_DAY),
      env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?1').bind(now - SECONDS_PER_DAY),
      // Retention: raw QSOs of completed games older than the retention period (final standings are kept).
      env.DB.prepare(
        `DELETE FROM qsos WHERE id IN (
           SELECT q.id FROM qsos q JOIN games g ON g.id = q.game_id
            WHERE g.finalised_at IS NOT NULL AND g.ends_at <= ?1 LIMIT 2000)`,
      ).bind(cutoff),
      env.DB.prepare("UPDATE credentials SET revoked_at = ?1 WHERE kind = 'recovery_code' AND revoked_at IS NULL AND used_at IS NULL AND expires_at < ?1").bind(
        now,
      ),
      // Audit retention (ADR-0031): the two rule-change actions stay, they are a month's public rule history.
      env.DB.prepare(
        `DELETE FROM audit_log WHERE id IN (
           SELECT id FROM audit_log WHERE at < ?1 AND action NOT IN ('game.set_modes', 'game.set_locator_rule') ORDER BY at LIMIT 2000)`,
      ).bind(now - AUDIT_RETENTION_DAYS * SECONDS_PER_DAY),
    ]);
    summary.sessionsDeleted = housekeeping[0]?.meta.changes ?? 0;
    summary.qsosExpired = housekeeping[2]?.meta.changes ?? 0;
    summary.auditDeleted = housekeeping[4]?.meta.changes ?? 0;
    log('info', 'scheduled_complete', summary);
  } catch (e) {
    log('error', 'scheduled_failed', { error: e instanceof Error ? e.message.slice(0, 300) : 'unknown' });
    throw e;
  }
  return summary;
}
