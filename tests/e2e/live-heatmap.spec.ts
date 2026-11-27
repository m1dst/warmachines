/**
 * Live heatmap (ADR-0017) against a fake MQTT feed: the real feed is never contacted in tests.
 * The fake answers CONNECT with CONNACK and SUBSCRIBE by publishing spots for the first
 * subscribed square, as the real feed's topic and JSON layout.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const FEED = 'wss://mqtt.pskreporter.info:1886/mqtt';

function publish(topic: string, payload: string): Buffer {
  const t = Buffer.from(topic);
  const body = Buffer.concat([Buffer.from([t.length >> 8, t.length & 255]), t, Buffer.from(payload)]);
  const len: number[] = [];
  let n = body.length;
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n) d |= 128;
    len.push(d);
  } while (n);
  return Buffer.concat([Buffer.from([0x30, ...len]), body]);
}

async function fakeFeed(page: Page): Promise<{ topics: () => string[] }> {
  let topics: string[] = [];
  await page.routeWebSocket(FEED, (ws) => {
    ws.onMessage((msg) => {
      const b = Buffer.isBuffer(msg) ? msg : Buffer.from(msg);
      if (b[0] === 0x10) ws.send(Buffer.from([0x20, 2, 0, 0]));
      if (b[0] === 0x82) {
        topics = [...b.toString('latin1').matchAll(/pskr\/filter\/v2\/[^\0#]*#/g)].map((m) => m[0]);
        const square = topics[0]!.split('/')[7]!;
        const now = Math.floor(Date.now() / 1000);
        for (const [i, call] of ['DL1AAA', 'DL2BBB', 'DL3CCC'].entries())
          ws.send(
            publish(
              `pskr/filter/v2/20m/FT8/${call}/G0XYZ/${square}/IO91/230/223`,
              JSON.stringify({ sc: call, sl: `${square}ab`, b: '20m', md: 'FT8', t: now - 60 * i }),
            ),
          );
      }
    });
  });
  return { topics: () => topics };
}

test('live heatmap: opt-in, counts stations per square, shows callsigns, passes axe', async ({ page }) => {
  const feed = await fakeFeed(page);
  await page.goto('/');
  const toggle = page.getByRole('checkbox', { name: 'Live heatmap' });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(page.getByRole('status')).toContainText(/Live: 3 stations heard transmitting from 1 square/);
  const square = feed.topics()[0]!.split('/')[7]!;
  // Blocked (sea) squares are not subscribed.
  expect(feed.topics().length).toBeLessThan(100);
  const cell = page.getByRole('button', { name: new RegExp(`square ${square}:.*3 stations heard live`) });
  await expect(cell).toContainText('3');
  await cell.click();
  await expect(page.locator('.board__details')).toContainText('DL1AAA');
  await expect(page.locator('.heat-legend')).toBeVisible();

  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

  // The choice is remembered, and switching off removes the overlay.
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Live heatmap' })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Live heatmap' }).uncheck();
  await expect(page.locator('.board__heat')).toHaveCount(0);
});
