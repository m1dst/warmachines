/**
 * Spec 011 (adopt radio-kit): War Machines' product identity is frozen. It must equal the kit's
 * copy field by field, or existing access keys, recovery codes, sessions and cookies stop working.
 */
import { WAR_MACHINES_IDENTITY } from '@sdarc/radio-kit/auth';
import { describe, expect, it } from 'vitest';
import { IDENTITY } from '../src/identity.js';

describe('product identity', () => {
  it("equals the kit's War Machines identity", () => {
    expect(IDENTITY).toEqual(WAR_MACHINES_IDENTITY);
  });

  it('keeps the values existing credentials depend on', () => {
    expect(IDENTITY).toMatchObject({
      keyPrefix: 'WM',
      cryptoDomain: 'war-machines',
      sessionCookie: '__Host-wm_session',
      ipHashFallbackSaltRoot: 'war-machines',
    });
  });
});
