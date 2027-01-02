/** Every address of the API. Separate from the Worker's entry point so tests can list them (spec 020). */
import { Router } from '../http/router.js';
import { registerAuthRoutes } from './auth.js';
import { registerGameRoutes } from './games.js';
import { registerImportRoutes } from './imports.js';
import { registerMeRoutes } from './me.js';
import { registerOrganiserRoutes } from './organiser.js';

export const router = new Router();
registerGameRoutes(router);
registerAuthRoutes(router);
registerImportRoutes(router);
registerMeRoutes(router);
registerOrganiserRoutes(router);
