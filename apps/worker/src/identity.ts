/**
 * War Machines' product identity (spec 011-adopt-radio-kit). Frozen: these values are part of
 * every access key, recovery code, session token and cookie already issued, so changing one would
 * lock players out. test/identity.test.ts pins it to the kit's copy (WAR_MACHINES_IDENTITY).
 */
import { defineProductIdentity } from '@sdarc/radio-kit/auth';

export const IDENTITY = defineProductIdentity({
  productId: 'war-machines',
  displayName: 'War Machines',
  keyPrefix: 'WM',
  cryptoDomain: 'war-machines',
  sessionCookie: '__Host-wm_session',
  ipHashFallbackSaltRoot: 'war-machines',
  manifestDir: '.wm',
  backup: { extension: '.wmbak', cryptoDomain: 'wmbak/1', magic: 'WMBAK1\n' },
  webStoragePrefix: 'wm.',
});
