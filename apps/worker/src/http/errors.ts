/** Errors (spec 011-adopt-radio-kit): radio-kit's HttpError, with War Machines' codes and statuses. */
import { HttpError } from '@sdarc/radio-kit/http';
import { ERROR_STATUS, type ErrorCode } from '@war-machines/shared';

export { classifyPlatformError } from '@sdarc/radio-kit/http';

/** Structured API error. Messages must never contain secrets or hidden game data. */
export class ApiError extends HttpError {
  declare readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>, headers?: Record<string, string>) {
    super(code, message, details, headers, ERROR_STATUS[code]);
  }
}
