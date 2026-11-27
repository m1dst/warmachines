import { ERROR_STATUS, type ErrorCode } from '@war-machines/shared';

/** Structured API error. Messages must never contain secrets or hidden game data. */
export class ApiError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = ERROR_STATUS[code];
  }
}

/** Maps D1/platform failures caused by exhausted free-tier quotas to QUOTA_EXCEEDED. */
export function classifyPlatformError(err: unknown): ApiError | null {
  const msg = err instanceof Error ? err.message : String(err);
  if (/exceeded|quota|limit.*(reached|exceeded)|too many requests|D1_ERROR.*(overloaded|rate)/i.test(msg)) {
    return new ApiError('QUOTA_EXCEEDED', "The club's free daily database allowance appears to be used up. Please try again after 00:00 UTC.");
  }
  return null;
}
