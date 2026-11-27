/**
 * Starts the full stack for end-to-end tests: production build of the SPA, a fresh isolated
 * local D1 (migrations applied), and `wrangler dev` serving assets + API on one origin.
 * Usage: tsx scripts/e2e-server.ts [--port 8788] [--no-build]
 */
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bool, num, parseArgs } from './lib/args.js';
import { LOCAL_DB_ID, packageVersion, renderWranglerConfig } from './lib/manifest.js';
import { run, wrangler, wranglerBin } from './lib/wrangler.js';

async function main(): Promise<void> {
  const args = parseArgs();
  const port = num(args, 'port', 8788);
  const state = resolve('.wrangler', `e2e-state-${port}`);
  const config = resolve('wrangler.e2e.generated.jsonc');
  if (!bool(args, 'no-build'))
    await run(process.execPath, [join('node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', join('apps', 'web', 'vite.config.ts')], {
      inherit: true,
    });
  writeFileSync(
    config,
    renderWranglerConfig({
      workerName: 'war-machines-e2e',
      databaseName: 'war-machines-e2e-db',
      databaseId: LOCAL_DB_ID,
      environment: 'development',
      installationId: 'e2e',
      appVersion: packageVersion(),
      buildId: 'e2e',
    }),
  );
  rmSync(state, { recursive: true, force: true });
  await wrangler(['d1', 'migrations', 'apply', 'DB', '-c', config, '--local', '--persist-to', state], { env: { CI: 'true' } });
  const child = spawn(
    process.execPath,
    [wranglerBin(), 'dev', '-c', config, '--port', String(port), '--local', '--persist-to', state, '--show-interactive-dev-session=false'],
    {
      stdio: 'inherit',
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
    },
  );
  const stop = () => child.kill();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('exit', stop);
  await new Promise((r) => child.on('exit', r));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
