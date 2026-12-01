/**
 * Post-deployment smoke checks against a running installation (remote or local). Read-only:
 * never registers players or writes data.
 */
export interface SmokeResult {
  name: string;
  ok: boolean;
  detail: string;
}

async function fetchRetry(url: string, init: RequestInit = {}, attempts = 1): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fetch(url, { redirect: 'manual', ...init });
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  throw last;
}

/** Waits until the health endpoint answers (new workers.dev routes can take a minute). */
export async function waitForHealthy(base: string, timeoutMs = 120_000): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const r = await fetch(`${base}/api/v1/health`);
      if (r.ok) return true;
    } catch {
      /* not yet reachable */
    }
    await new Promise((r) => setTimeout(r, 4000));
  }
  return false;
}

export interface WaitForVersionOptions {
  /** Consecutive reads that must report `version` (default 3). */
  stableReads?: number;
  /** Delay between reads in ms (default 2000). */
  intervalMs?: number;
  /** For tests. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/**
 * Waits until the site reports `version` (a new deployment takes a few seconds to replace the old
 * one everywhere). Cloudflare rolls a version out across its servers over a few seconds, so one
 * matching answer can still be followed by an old one (deploy run 46706360359): the version must be
 * seen `stableReads` times in a row, and any other answer starts the count again. Returns the last
 * version seen, so a timeout can be reported precisely.
 */
export async function waitForVersion(base: string, version: string, timeoutMs = 90_000, opts: WaitForVersionOptions = {}): Promise<string | null> {
  const stableReads = opts.stableReads ?? 3;
  const intervalMs = opts.intervalMs ?? 2000;
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const until = now() + timeoutMs;
  let lastSeen: string | null = null;
  let streak = 0;
  while (now() < until) {
    let current: string | null = null;
    try {
      const r = await doFetch(`${base}/api/v1/version`, { headers: { 'Cache-Control': 'no-cache' } });
      if (r.ok) current = ((await r.json()) as { version?: string }).version ?? null;
    } catch {
      /* not yet reachable */
    }
    if (current !== null) lastSeen = current;
    streak = current === version ? streak + 1 : 0;
    if (streak >= stableReads) return current;
    await sleep(intervalMs);
  }
  return lastSeen;
}

export interface PollVersionOptions {
  /** How long the Version check keeps asking for the expected version (default 60 s). */
  versionWaitMs?: number;
  /** Delay between version reads in ms (default 2000). */
  intervalMs?: number;
  /** For tests. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/**
 * The Version smoke check: asks for `/api/v1/version` until it reports `version`, for up to
 * `versionWaitMs`. Right after a deploy Cloudflare can still answer from the old version for a
 * while, even after several new answers in a row (deploy runs 46706360359 and 46727140810), so a
 * single read is not enough. Fails only if the expected version never appears.
 */
export async function pollVersion(base: string, version: string, opts: PollVersionOptions = {}): Promise<Record<string, any>> {
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const waitMs = opts.versionWaitMs ?? 60_000;
  const until = now() + waitMs;
  let last: string;
  for (;;) {
    try {
      const r = await doFetch(`${base}/api/v1/version`, { headers: { 'Cache-Control': 'no-cache' }, redirect: 'manual' });
      if (r.ok) {
        const json = (await r.json()) as Record<string, any>;
        if (json.version === version) return json;
        last = String(json.version);
      } else last = `HTTP ${r.status}`;
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
    if (now() >= until) throw new Error(`expected ${version}, still got ${last} after ${Math.round(waitMs / 1000)} s`);
    await sleep(opts.intervalMs ?? 2000);
  }
}

export async function runSmoke(base: string, expect: { clubName?: string; version?: string } = {}, opts: PollVersionOptions = {}): Promise<SmokeResult[]> {
  const results: SmokeResult[] = [];
  const check = async (name: string, fn: () => Promise<string>) => {
    try {
      results.push({ name, ok: true, detail: await fn() });
    } catch (e) {
      results.push({ name, ok: false, detail: e instanceof Error ? e.message : String(e) });
    }
  };
  const getJson = async (path: string, status = 200) => {
    const r = await fetchRetry(`${base}${path}`, {}, 3);
    if (r.status !== status) throw new Error(`${path} returned ${r.status}`);
    return { json: (await r.json()) as Record<string, any>, headers: r.headers };
  };

  await check('API health + D1', async () => {
    const { json } = await getJson('/api/v1/health');
    if (json.database !== 'ok') throw new Error('database not ok');
    return `database ${json.database}`;
  });
  await check('Version', async () => {
    const json = expect.version ? await pollVersion(base, expect.version, opts) : (await getJson('/api/v1/version')).json;
    return `v${json.version} build ${json.build}, engine ${json.engineVersion}`;
  });
  await check('Public config', async () => {
    const { json } = await getJson('/api/v1/config');
    if (expect.clubName && json.clubName !== expect.clubName) throw new Error(`club name is "${json.clubName}"`);
    return `${json.clubName}; registration ${json.registrationMode}; open games ${(json.openGames as { id: string }[]).map((g) => g.id).join(', ')}`;
  });
  let gameId = '';
  await check('Current game + rules snapshot', async () => {
    const { json } = await getJson('/api/v1/games/current');
    gameId = json.id;
    if (!/^[0-9a-f]{64}$/.test(json.fleetCommitment)) throw new Error('missing fleet commitment');
    return `${json.id} (${json.state}), allowance ${json.rules.qsoAllowance}, fleet ${json.rules.fleet.map((m: { length: number }) => m.length).join('/')}`;
  });
  await check('Hidden fleet protected', async () => {
    const r = await fetchRetry(`${base}/api/v1/games/${gameId}/fleet`);
    if (r.status !== 403) throw new Error(`fleet endpoint returned ${r.status}`);
    const body = await (await fetchRetry(`${base}/api/v1/games/${gameId}`)).text();
    if (/fleet_seed|cells_json/.test(body)) throw new Error('secret columns visible');
    return 'fleet not exposed before reveal';
  });
  await check('Auth (anonymous)', async () => {
    const { json } = await getJson('/api/v1/auth/me');
    if (json.authenticated !== false) throw new Error('unexpected principal');
    return 'anonymous session reported';
  });
  await check('CSRF protection', async () => {
    const r = await fetchRetry(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: '{}',
    });
    if (r.status !== 403) throw new Error(`cross-origin POST returned ${r.status}`);
    return 'cross-origin POST rejected';
  });
  await check('Frontend + security headers', async () => {
    const r = await fetchRetry(`${base}/`, {}, 3);
    const html = await r.text();
    if (!r.ok || !html.includes('id="root"')) throw new Error(`index returned ${r.status}`);
    const csp = r.headers.get('content-security-policy') ?? '';
    if (!csp.includes("frame-ancestors 'none'")) throw new Error('CSP header missing on assets');
    const spa = await fetchRetry(`${base}/leaderboard`);
    if (!spa.ok) throw new Error('SPA fallback not working');
    return 'SPA served with CSP; deep links fall back to index.html';
  });
  return results;
}

export function printSmoke(results: SmokeResult[]): boolean {
  for (const r of results) console.log(`  ${r.ok ? '✓' : '✗'} ${r.name}: ${r.detail}`);
  return results.every((r) => r.ok);
}
