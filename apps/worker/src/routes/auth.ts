/** Sign-in routes (ADR-0004; spec 011-adopt-radio-kit): radio-kit's handlers under War Machines' identity and policy. */
import { auth } from '../auth/auth.js';
import type { Router } from '../http/router.js';

export function registerAuthRoutes(router: Router): void {
  router.post('/auth/register', auth.register);
  router.post('/auth/login', auth.login);
  router.post('/auth/recover', auth.recover);
  router.post('/auth/rotate-key', auth.rotateKey);
  router.post('/auth/logout', auth.logout);
  router.get('/auth/me', auth.me);
}
