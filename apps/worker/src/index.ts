/**
 * War Machines Worker: serves /api/v1/* (static assets are served by Workers Static Assets
 * without invoking this code) and runs the daily lifecycle cron.
 */
import { API_PREFIX } from '@war-machines/shared';
import type { Env } from './env.js';
import { ApiError, classifyPlatformError } from './http/errors.js';
import { errorResponse, json } from './http/response.js';
import { Router, type RequestContext } from './http/router.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerGameRoutes } from './routes/games.js';
import { registerImportRoutes } from './routes/imports.js';
import { registerMeRoutes } from './routes/me.js';
import { runScheduled } from './scheduled.js';

const router = new Router();
registerGameRoutes(router);
registerAuthRoutes(router);
registerImportRoutes(router);
registerMeRoutes(router);

function requestNow(request: Request, env: Env): number {
  // Deterministic clock for automated tests only; ignored in every other environment.
  if (env.ENVIRONMENT === 'test') {
    const t = Number(request.headers.get('X-WM-Test-Now'));
    if (Number.isInteger(t) && t > 0) return t;
  }
  return Math.floor(Date.now() / 1000);
}

function logLine(level: string, event: string, fields: Record<string, unknown>): void {
  const line = JSON.stringify({ level, event, ...fields });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export async function handleApi(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const started = Date.now();
  const url = new URL(request.url);
  const requestId = request.headers.get('CF-Ray') ?? crypto.randomUUID();
  const c: RequestContext = {
    request,
    env,
    url,
    params: {},
    requestId,
    now: requestNow(request, env),
    ctx,
    responseHeaders: new Headers(),
    log: (level, event, fields = {}) => logLine(level, event, { requestId, ...fields }),
  };
  let response: Response;
  let code: string | undefined;
  try {
    const path = url.pathname.slice(API_PREFIX.length) || '/';
    if (!url.pathname.startsWith(API_PREFIX + '/') && url.pathname !== API_PREFIX) throw new ApiError('NOT_FOUND', 'Unknown API version. Use /api/v1/.');
    const { handler, params } = router.match(request.method, path);
    c.params = params;
    response = await handler(c);
  } catch (err) {
    const apiErr = err instanceof ApiError ? err : classifyPlatformError(err);
    if (apiErr) {
      code = apiErr.code;
      response = errorResponse(apiErr, requestId);
    } else {
      code = 'INTERNAL_ERROR';
      // Log the error class and message only — never request bodies, cookies or keys.
      c.log('error', 'unhandled_error', { error: err instanceof Error ? `${err.name}: ${err.message}`.slice(0, 500) : 'unknown' });
      response = errorResponse(new ApiError('INTERNAL_ERROR', 'Something went wrong. Please try again later.'), requestId);
    }
  }
  const headers = new Headers(response.headers);
  headers.set('X-Request-Id', requestId);
  c.responseHeaders.forEach((v, k) => headers.append(k, v));
  logLine(code && code !== 'NOT_FOUND' ? 'warn' : 'info', 'request', {
    requestId,
    method: request.method,
    path: url.pathname,
    status: response.status,
    ms: Date.now() - started,
    ...(code ? { code } : {}),
  });
  return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return handleApi(request, env, ctx);
    // Only reached for asset paths if run_worker_first is misconfigured; delegate to assets.
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });
  },
  async scheduled(controller, env, ctx): Promise<void> {
    ctx.waitUntil(runScheduled(env, Math.floor(controller.scheduledTime / 1000)));
  },
} satisfies ExportedHandler<Env>;
