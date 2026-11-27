/**
 * Engine and rules versions. Bump ENGINE_VERSION major when results for identical inputs
 * would change; keep old behaviour reachable for games that recorded the old version.
 */
export const ENGINE_VERSION = '1.0.0';
export const RULES_VERSION = '1.1.0'; // 1.1.0: optional `modes` (absent = FT8 only) and `locatorRequired` (absent = false)
