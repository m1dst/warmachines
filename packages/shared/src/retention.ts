/**
 * Audit entries are deleted this many days after they were written (spec 004 FR-433, ADR-0031).
 * Kept for good: `game.set_modes` and `game.set_locator_rule`, which hold a month's public rule
 * history (`loadRulesChanges`) and name a month, never a player.
 */
export const AUDIT_RETENTION_DAYS = 180;
