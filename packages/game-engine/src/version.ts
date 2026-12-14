/**
 * Engine and rules versions. Bump ENGINE_VERSION major when results for identical inputs
 * would change; keep old behaviour reachable for games that recorded the old version.
 */
export const ENGINE_VERSION = '1.0.0';
// 1.1.0: optional `modes`, `locatorRequired`; 1.2.0: `hitMode`; 1.3.0: `bands` (absent = all);
// 1.4.0: `hitMode` 'team', `armour`, `hideFleet` (absent = previous behaviour); 1.5.0: `uploadWithinHours`;
// 1.6.0: `fog` 'fog' | 'thick' (absent = no fog); 1.7.0: `modeChoice` (mode groups, spec 019) and `modes` lists up to 200
export const RULES_VERSION = '1.7.0';
