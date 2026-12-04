/** Cloudflare account operations through Wrangler (spec 011-adopt-radio-kit: radio-kit's, with the kit's runner). */
import * as kit from '@sdarc/radio-kit/ops';

export type { D1Info, WhoAmI } from '@sdarc/radio-kit/ops';
export { parseWorkersDevUrl } from '@sdarc/radio-kit/ops';

type Env = Record<string, string | undefined>;

export const whoami = (): Promise<kit.WhoAmI> => kit.whoami();
export const listD1 = (env: Env = {}): Promise<kit.D1Info[]> => kit.listD1(kit.wranglerRunner, env);
export const findD1 = (name: string, env: Env = {}): Promise<kit.D1Info | null> => kit.findD1(name, kit.wranglerRunner, env);
/** Creates the database only if it does not exist (never deletes or replaces). */
export const ensureD1 = (name: string, env: Env = {}): Promise<{ db: kit.D1Info; created: boolean }> => kit.ensureD1(name, kit.wranglerRunner, env);
/** Secret names on the Worker, or null if the Worker does not exist yet. */
export const secretNames = (config: string, env: Env = {}): Promise<string[] | null> => kit.secretNames(config, kit.wranglerRunner, env);

/**
 * Deploys the Worker + assets. Secrets (e.g. a newly generated IP_HASH_SALT) go with the version
 * through a temporary 0600 file that is deleted immediately; values are never logged.
 */
export function deployWorker(opts: {
  config: string;
  secrets?: Record<string, string>;
  message?: string;
  env?: Env;
}): Promise<{ url: string | null; output: string }> {
  return kit.deployWorker(opts);
}
