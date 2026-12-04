/**
 * npm run dev — local full stack without a Cloudflare account:
 *   1. render wrangler.dev.jsonc (local D1, ENVIRONMENT=development)
 *   2. apply migrations to the local D1 (Miniflare state in .wrangler/)
 *   3. seed default settings (idempotent)
 *   4. run `wrangler dev` (API + assets on :8787) and Vite (UI on :5173, proxying /api)
 * Flags: --setup-only (stop after step 3), --no-vite (serve built assets only on :8787)
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { bool, parseArgs } from './lib/args.js';
import { D1, sql } from './lib/d1.js';
import { DEV_CONFIG, ensureDevConfig } from './lib/manifest.js';
import { wranglerBin } from './lib/wrangler.js';

async function main(): Promise<void> {
  const args = parseArgs();
  ensureDevConfig();
  console.log(`• Rendered ${DEV_CONFIG}`);
  const db = new D1({ target: 'local' });
  console.log('• Applying migrations to local D1…');
  await db.applyMigrations();
  await db.exec([
    sql`INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES ('club.name', ${JSON.stringify('War Machines (local development)')}, ${Math.floor(Date.now() / 1000)})`,
  ]);
  await db.close();
  console.log('• Local database ready.');
  const dist = join('apps', 'web', 'dist');
  if (!existsSync(join(dist, 'index.html'))) {
    mkdirSync(dist, { recursive: true });
    writeFileSync(
      join(dist, 'index.html'),
      '<!doctype html><title>War Machines</title><p>Run <code>npm run build</code> or use the Vite dev server on :5173.</p>',
    );
  }
  if (bool(args, 'setup-only')) return;

  const children = [
    spawn(process.execPath, [wranglerBin(), 'dev', '-c', DEV_CONFIG, '--port', '8787', '--local', '--show-interactive-dev-session=false'], {
      stdio: 'inherit',
    }),
  ];
  if (!bool(args, 'no-vite')) {
    children.push(
      spawn(process.execPath, [join('node_modules', 'vite', 'bin', 'vite.js'), '--config', join('apps', 'web', 'vite.config.ts')], { stdio: 'inherit' }),
    );
    console.log('\n  War Machines UI:  http://localhost:5173   (API proxied to http://localhost:8787)\n');
  }
  const stop = () => children.forEach((c) => c.kill());
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  await Promise.race(children.map((c) => new Promise((r) => c.on('exit', r))));
  stop();
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
