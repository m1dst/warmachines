/**
 * Typed client for /api/v1 with structured errors, transient-failure detection and session-expiry
 * signalling (spec 011-adopt-radio-kit: radio-kit's client, with War Machines' prefix and hints).
 */
import { createApiClient } from '@sdarc/radio-kit/web';
import { API_PREFIX, ERROR_HINTS } from '@war-machines/shared';

export { ApiClientError } from '@sdarc/radio-kit/web';

export const apiClient = createApiClient({ prefix: API_PREFIX, hints: ERROR_HINTS });

export const api = apiClient.request;
export const get = apiClient.get;
export const post = apiClient.post;
export const onSessionLost = apiClient.onSessionLost;
/** True for failures worth retrying automatically (network, rate limit, server/quota hiccups). */
export const isTransient = apiClient.isTransient;
export const errorText = apiClient.errorText;
