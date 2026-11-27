/**
 * Optional "remember my access key on this device" (spec 004 FR-412a). Off unless the player
 * ticks it. The key sits in this browser's localStorage, so anyone using this browser profile can
 * sign in as the player; the UI says so. Cleared on sign-out, from the profile page, and as soon as
 * the server rejects it (e.g. after a key rotation or organiser recovery). The session cookie
 * itself never goes into browser storage (FR-412).
 */
import { normalizeAccessKey, normalizeCallsign } from '@war-machines/shared';

const STORAGE_KEY = 'wm.rememberedKey.v1';

export interface RememberedKey {
  callsign: string;
  accessKey: string;
}

/** The remembered key, or null if none, storage is unavailable, or the stored value is malformed. */
export function loadRememberedKey(): RememberedKey | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<RememberedKey>;
    if (typeof v.callsign !== 'string' || typeof v.accessKey !== 'string' || !normalizeAccessKey(v.accessKey)) return null;
    return { callsign: v.callsign, accessKey: v.accessKey };
  } catch {
    return null;
  }
}

/** Stores the key for automatic sign-in on this device. Returns false if storage is unavailable. */
export function rememberKey(callsign: string, accessKey: string): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ callsign: normalizeCallsign(callsign), accessKey }));
    return true;
  } catch {
    return false;
  }
}

export function forgetKey(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage unavailable: nothing is stored.
  }
}

/** Whether a key is remembered for this callsign on this device. */
export function isRemembered(callsign?: string): boolean {
  const k = loadRememberedKey();
  return !!k && (callsign === undefined || k.callsign === normalizeCallsign(callsign));
}
