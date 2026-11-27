// Manual visual-review helper (not part of the test suite):
//   node tests/e2e/screens.mjs <baseURL> <outDir>
// Registers a demo member, uploads a synthetic log, and captures key pages at desktop and phone sizes.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const base = process.argv[2] ?? 'http://localhost:8790';
const out = process.argv[3] ?? 'screens';
mkdirSync(out, { recursive: true });

const now = new Date();
const grids = [
  'JO31',
  'JO40',
  'JN18',
  'JO70',
  'JN45',
  'JN97',
  'JN88',
  'JO22',
  'JO30',
  'JN58',
  'JN69',
  'JO50',
  'JO60',
  'JN47',
  'JN55',
  'JO41',
  'JO51',
  'JN79',
  'JN86',
  'JO32',
];
const field = (n, v) => `<${n}:${Buffer.byteLength(v)}>${v} `;
const adif =
  '<EOH>\n' +
  grids
    .map((g, i) => {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 6, i));
      return (
        field('CALL', `DL${i % 9}X${String.fromCharCode(65 + i)}`) +
        field('GRIDSQUARE', g) +
        field('MODE', 'FT8') +
        field('QSO_DATE', d.toISOString().slice(0, 10).replace(/-/g, '')) +
        field('TIME_ON', d.toISOString().slice(11, 19).replace(/:/g, '')) +
        field('BAND', '20m') +
        '<EOR>'
      );
    })
    .join('\n');

const browser = await chromium.launch();
for (const [name, viewport] of [
  ['desktop', { width: 1366, height: 900 }],
  ['phone', { width: 390, height: 844 }],
]) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(base + '/');
  await page.waitForSelector('main h1');
  await page.screenshot({ path: join(out, `${name}-welcome.png`), fullPage: true });
  const call = `M${name === 'desktop' ? 1 : 2}SCR`;
  await page.goto(base + '/join');
  await page.getByLabel('Your callsign').fill(call);
  await page.getByTestId('adif-input').setInputFiles({ name: 'log.adi', mimeType: 'text/plain', buffer: Buffer.from(adif) });
  await page.getByRole('region', { name: 'Import preview' }).waitFor();
  await page.screenshot({ path: join(out, `${name}-join-preview.png`), fullPage: true });
  await page.getByRole('button', { name: 'Register and upload' }).click();
  await page.getByTestId('access-key').waitFor();
  await page.screenshot({ path: join(out, `${name}-key.png`) });
  await page.getByLabel('I have saved my access key somewhere safe').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('heading', { name: 'Upload complete' }).waitFor();
  await page.goto(base + '/board');
  await page.waitForSelector('.board__grid');
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(out, `${name}-board.png`), fullPage: true });
  await page.goto(base + '/leaderboard');
  await page.waitForSelector('table');
  await page.screenshot({ path: join(out, `${name}-leaderboard.png`), fullPage: true });
  await ctx.close();
}
await browser.close();
console.log('screenshots written to', out);
