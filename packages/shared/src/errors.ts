/** Stable API error codes and their HTTP statuses. Never rename a code; add new ones. */
export const ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  SESSION_EXPIRED: 401,
  INVALID_CREDENTIALS: 401,
  RECOVERY_INVALID: 401,
  FORBIDDEN: 403,
  CSRF_REJECTED: 403,
  REGISTRATION_CLOSED: 403,
  NOT_ALLOWLISTED: 403,
  ACCOUNT_SUSPENDED: 403,
  TURNSTILE_FAILED: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  CALLSIGN_TAKEN: 409,
  GAME_NOT_OPEN: 409,
  GAME_COMPLETED: 409,
  IMPORT_CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  QUOTA_EXCEEDED: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export interface ApiErrorBody {
  error: { code: ErrorCode; message: string; details?: Record<string, unknown> };
  requestId: string;
}

/** User-facing explanations used by the frontend when the server message is unavailable. */
export const ERROR_HINTS: Partial<Record<ErrorCode, string>> = {
  SESSION_EXPIRED: 'Your session has expired. Please sign in again with your callsign and access key.',
  UNAUTHENTICATED: 'Please sign in with your callsign and access key.',
  RATE_LIMITED: 'Too many attempts. Please wait a few minutes and try again.',
  QUOTA_EXCEEDED:
    "The club's free Cloudflare allowance for today has been used up. Uploads will work again after 00:00 UTC.",
  PAYLOAD_TOO_LARGE: 'That upload batch was too large. Please retry; the app will send smaller batches.',
  REGISTRATION_CLOSED: 'Registration is closed. Please contact your club organiser.',
  NOT_ALLOWLISTED: 'This callsign is not on the club list. Please contact your club organiser.',
};
