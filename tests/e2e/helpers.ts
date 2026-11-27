import type { Page } from '@playwright/test';

/** Builds a synthetic WSJT-X style ADIF for the current UTC month (dates are always valid "now"). */
export function adifForCurrentMonth(station: string, contacts: { call: string; grid?: string; band?: string; mode?: string; dayOffset?: number }[]): Buffer {
  const now = new Date();
  const field = (n: string, v: string) => `<${n}:${Buffer.byteLength(v)}>${v} `;
  const lines = contacts.map((c, i) => {
    // Spread contacts over the elapsed part of the month, never in the future.
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0) +
        Math.min(i * 60_000 + (c.dayOffset ?? 0) * 86_400_000, Math.max(0, now.getTime() - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 120_000)),
    );
    const date = d.toISOString().slice(0, 10).replace(/-/g, '');
    const time = d.toISOString().slice(11, 19).replace(/:/g, '');
    return (
      field('CALL', c.call) +
      (c.grid ? field('GRIDSQUARE', c.grid) : '') +
      field('MODE', c.mode ?? 'FT8') +
      field('QSO_DATE', date) +
      field('TIME_ON', time) +
      field('BAND', c.band ?? '20m') +
      field('STATION_CALLSIGN', station) +
      field('MY_GRIDSQUARE', 'IO91WM') +
      '<EOR>'
    );
  });
  return Buffer.from(`Synthetic test log\n<ADIF_VER:5>3.1.4 <EOH>\n${lines.join('\n')}\n`);
}

export const STANDARD_CONTACTS = [
  { call: 'DL1AAA', grid: 'JO31' },
  { call: 'DL2BBB', grid: 'JO40' },
  { call: 'F5CCC', grid: 'JN18' },
  { call: 'OK1DDD', grid: 'JO70' },
  { call: 'I2EEE', grid: 'JN45ab' },
  { call: 'W1FFF', grid: 'FN31' },
  { call: 'SP3GGG' },
  { call: 'S51HHH', grid: 'JN76', mode: 'FT4' },
  { call: 'HA5III', grid: 'JN97' },
  { call: 'OE1JJJ', grid: 'JN88' },
];

let counter = 0;
export function uniqueCallsign(): string {
  counter++;
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const t = Date.now() + counter * 7919;
  return `M${t % 10}${letters[Math.floor(t / 10) % 24]}${letters[Math.floor(t / 240) % 24]}${letters[Math.floor(t / 5760) % 24]}`;
}

export async function joinWithLog(page: Page, callsign: string, contacts = STANDARD_CONTACTS): Promise<string> {
  await page.goto('/join');
  await page.getByLabel('Your callsign').fill(callsign);
  await page.getByTestId('adif-input').setInputFiles({ name: 'wsjtx_log.adi', mimeType: 'text/plain', buffer: adifForCurrentMonth(callsign, contacts) });
  await page.getByRole('region', { name: 'Import preview' }).waitFor();
  await page.getByRole('button', { name: 'Register and upload' }).click();
  const key = (await page.getByTestId('access-key').textContent())!.trim();
  await page.getByLabel('I have saved my access key somewhere safe').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('heading', { name: 'Upload complete' }).waitFor();
  return key;
}
