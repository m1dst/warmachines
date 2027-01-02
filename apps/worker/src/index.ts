/**
 * War Machines Worker: serves /api/v1/* (static assets are served by Workers Static Assets
 * without invoking this code) and runs the daily lifecycle cron.
 */
import { createApiHandler } from '@sdarc/radio-kit/http';
import { API_PREFIX } from '@war-machines/shared';
import type { Env } from './env.js';
import { json } from './http/response.js';
import { router } from './routes/index.js';
import { runScheduled } from './scheduled.js';

/** Request ids, the test clock (X-WM-Test-Now, honoured only in tests), error envelopes and one log line per request. */
export const handleApi = createApiHandler<Env>({ prefix: API_PREFIX, router, testClockHeader: 'X-WM-Test-Now' });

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
