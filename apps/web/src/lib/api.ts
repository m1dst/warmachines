/** Typed client for /api/v1 with structured errors, retry for transient failures and session-expiry signalling. */
import { API_PREFIX, ERROR_HINTS, type ApiErrorBody, type ErrorCode } from '@war-machines/shared';

export class ApiClientError extends Error {
  constructor(
    readonly code: ErrorCode | 'NETWORK_ERROR',
    message: string,
    readonly status: number,
    readonly details?: Record<string, unknown>,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

type Listener = () => void;
const sessionListeners = new Set<Listener>();
export function onSessionLost(l: Listener): () => void {
  sessionListeners.add(l);
  return () => sessionListeners.delete(l);
}

export async function api<T>(method: 'GET' | 'POST', path: string, body?: unknown, opts: { signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_PREFIX}${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined || method === 'POST' ? { 'Content-Type': 'application/json' } : {},
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiClientError('NETWORK_ERROR', 'Could not reach the server. Check your connection and try again.', 0);
  }
  if (res.ok) return (await res.json()) as T;
  let parsed: ApiErrorBody | null = null;
  try {
    parsed = (await res.json()) as ApiErrorBody;
  } catch {
    /* non-JSON error */
  }
  const code = (parsed?.error.code ?? 'INTERNAL_ERROR') as ErrorCode;
  if (code === 'SESSION_EXPIRED') sessionListeners.forEach((l) => l());
  const retryAfter = Number(res.headers.get('Retry-After') ?? '') || undefined;
  throw new ApiClientError(code, parsed?.error.message ?? ERROR_HINTS[code] ?? `Request failed (${res.status})`, res.status, parsed?.error.details, retryAfter);
}

export const get = <T>(path: string, signal?: AbortSignal) => api<T>('GET', path, undefined, { signal });
export const post = <T>(path: string, body?: unknown) => api<T>('POST', path, body);

/** True for failures worth retrying automatically (network, rate limit, server/quota hiccups). */
export function isTransient(e: unknown): boolean {
  return e instanceof ApiClientError && (e.code === 'NETWORK_ERROR' || e.status === 429 || e.status >= 500);
}

export function errorText(e: unknown): string {
  if (e instanceof ApiClientError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Unexpected error';
}
