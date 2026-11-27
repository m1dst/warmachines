import type { ApiErrorBody } from '@war-machines/shared';
import type { ApiError } from './errors.js';

/** Security headers for every API response (assets get theirs from public/_headers). */
export const API_SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

export function json(body: unknown, init: { status?: number; headers?: Record<string, string>; cache?: string } = {}): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': init.cache ?? 'no-store',
    ...API_SECURITY_HEADERS,
    ...init.headers,
  });
  return new Response(JSON.stringify(body), { status: init.status ?? 200, headers });
}

export function errorResponse(err: ApiError, requestId: string): Response {
  const body: ApiErrorBody = {
    error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
    requestId,
  };
  return json(body, { status: err.status, headers: { 'X-Request-Id': requestId, ...err.headers } });
}
