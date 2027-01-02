/**
 * API error codes and their HTTP statuses (spec 011-adopt-radio-kit): radio-kit's codes plus War
 * Machines' own game codes. Never rename a code; add new ones.
 */
import { defineErrorCodes, ERROR_HINTS as KIT_ERROR_HINTS, type ApiErrorBody as KitApiErrorBody } from '@sdarc/radio-kit/http/errors';

export const GAME_ERRORS = defineErrorCodes({
  GAME_NOT_OPEN: 409,
  GAME_COMPLETED: 409,
  /** An organiser action the account's state or the role does not allow (spec 020); `details.reason` names the case. */
  ORGANISER_REFUSED: 409,
});

export const ERROR_STATUS = GAME_ERRORS.status;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** `details.reason` of ORGANISER_REFUSED (spec 020, contracts/api.md). */
export type OrganiserRefusal =
  | 'self'
  | 'target_organiser'
  | 'unchanged'
  | 'not_active'
  | 'not_suspended'
  | 'deleted'
  | 'not_registered'
  | 'no_key'
  | 'already_organiser'
  | 'not_organiser'
  | 'last_organiser';

export type ApiErrorBody = KitApiErrorBody<ErrorCode>;

/** User-facing explanations used by the frontend when the server message is unavailable (the kit's wording, D5). */
export const ERROR_HINTS: Partial<Record<ErrorCode, string>> = KIT_ERROR_HINTS;
