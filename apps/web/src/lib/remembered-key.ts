/**
 * Optional "remember my access key on this device" (spec 004 FR-412a). Off unless the player
 * ticks it. The key sits in this browser's localStorage, so anyone using this browser profile can
 * sign in as the player; the UI says so. Cleared on sign-out, from the profile page, and as soon as
 * the server rejects it (e.g. after a key rotation or organiser recovery). The session cookie
 * itself never goes into browser storage (FR-412). Spec 011-adopt-radio-kit: radio-kit's store,
 * under War Machines' storage key (wm.rememberedKey.v1), so a key remembered before still loads.
 */
import { rememberedKey, type RememberedKey } from '@sdarc/radio-kit/web';
import { KEY_PREFIX } from '@war-machines/shared';

export type { RememberedKey };

export const keyStore = rememberedKey({ webStoragePrefix: 'wm.', keyPrefix: KEY_PREFIX });

export function loadRememberedKey(): RememberedKey | null {
  return keyStore.load();
}

export function rememberKey(callsign: string, accessKey: string): boolean {
  return keyStore.remember(callsign, accessKey);
}

export function forgetKey(): void {
  keyStore.forget();
}

export function isRemembered(callsign?: string): boolean {
  return keyStore.isRemembered(callsign);
}
