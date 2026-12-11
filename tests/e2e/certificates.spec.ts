/**
 * Battle certificates (spec 016) in a real browser: November 2026 is final (fixtures/end-of-game.ts)
 * and G4ME came joint second. Checks the certificate page, its fleet check, the PNG and PDF downloads,
 * the links that lead to it, and the page's accessibility.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { FINAL, ME } from './fixtures/end-of-game.js';
import { mockCertificates } from './fixtures/certificates.js';

const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) =>
        `${v.id}: ${v.nodes
          .map((n) => n.target.join(' '))
          .slice(0, 3)
          .join(', ')}`,
    );

test.describe('battle certificates', () => {
  test('the certificate shows, verifies the fleet and passes an accessibility check', async ({ page }) => {
    await mockCertificates(page);
    await page.goto(`/certificates/${FINAL}/${ME}`);
    await expect(page.getByRole('heading', { level: 1, name: `Certificate: ${ME}, November 2026` })).toBeVisible();
    await expect(page.getByRole('note')).toContainText('Verified: this certificate matches the final standings of November 2026 on this site.');
    const svg = page.getByRole('img', { name: `Certificate: ${ME}, November 2026` });
    await expect(svg).toBeVisible();
    // The fleet check runs in the browser against the published commitment.
    await expect(page.locator('.certificate__facts')).toContainText(/Fleet check\s*Fleet verified/);
    await expect(page.locator('.certificate__facts')).toContainText('Silver');
    expect(await serious(page)).toEqual([]);
  });

  test('downloads a PNG and a PDF', async ({ page }) => {
    await mockCertificates(page);
    await page.goto(`/certificates/${FINAL}/${ME}`);
    await expect(page.locator('.certificate__facts')).toContainText(/Fleet check\s*Fleet verified/);

    const [png] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PNG' }).click()]);
    expect(png.suggestedFilename()).toMatch(/\.png$/);
    const pngBytes = await (await png.createReadStream()).toArray();
    const pngBuf = Buffer.concat(pngBytes);
    expect(pngBuf.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(pngBuf.readUInt32BE(16)).toBe(3508);
    expect(pngBuf.readUInt32BE(20)).toBe(2480);
    await expect(page.getByRole('status').filter({ hasText: 'PNG downloaded' })).toBeVisible();

    const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF' }).click()]);
    expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
    const pdfBuf = Buffer.concat(await (await pdf.createReadStream()).toArray());
    expect(pdfBuf.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
    expect(pdfBuf.toString('latin1')).toContain(ME);
  });

  test('the history page and final standings lead to certificates', async ({ page }) => {
    await mockCertificates(page);
    await page.goto(`/history/${FINAL}`);
    await expect(page.getByRole('link', { name: 'View my certificate' })).toHaveAttribute('href', `/certificates/${FINAL}/${ME}`);
    await expect(page.getByRole('link', { name: "G4WIN's certificate" })).toHaveAttribute('href', `/certificates/${FINAL}/G4WIN`);
  });

  test('my certificates on the profile page download straight away', async ({ page }) => {
    await mockCertificates(page);
    await page.goto('/profile');
    const item = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'November 2026' }) });
    await expect(item).toContainText('2nd of 4 · 14 points · Silver medal');
    const [png] = await Promise.all([page.waitForEvent('download'), item.getByRole('link', { name: 'Download the November 2026 certificate as PNG' }).click()]);
    expect(png.suggestedFilename()).toMatch(/\.png$/);
    expect(await serious(page)).toEqual([]);
  });

  test('fourth place, fleet kept secret: no medal, no board, and no square anywhere', async ({ page }) => {
    await mockCertificates(page, {
      change: (c) => ({
        ...c,
        rank: 4,
        tied: false,
        medal: null,
        achievements: [],
        game: { ...c.game, fleetRevealed: false },
        details: { ...c.details!, board: null, bestShot: { at: c.details!.bestShot!.at, machineName: c.details!.bestShot!.machineName } },
      }),
    });
    await page.goto(`/certificates/${FINAL}/${ME}`);
    const facts = page.locator('.certificate__facts');
    await expect(facts).toContainText('Served with distinction in November 2026');
    await expect(facts).toContainText('Fleet not revealed by the organiser');
    await expect(facts).not.toContainText('Medal');
    await expect(facts).toContainText('The organiser did not reveal this fleet');
    await expect(facts.getByText(/Destroyed the .* UTC$/)).toBeVisible();
    // No Maidenhead square in the details or the drawing (the board area's own name aside).
    const square = /\b[A-R]{2}\d\d\b/;
    expect(await facts.textContent()).not.toMatch(square);
    expect(await page.locator('.certificate__svg').textContent()).not.toMatch(square);
    expect(await serious(page)).toEqual([]);
  });

  test('members-only results ask a signed-out visitor to sign in', async ({ page }) => {
    await mockCertificates(page, { membersOnly: true });
    await page.goto(`/certificates/${FINAL}/${ME}`);
    await expect(page.getByRole('link', { name: 'Sign in' }).last()).toHaveAttribute(
      'href',
      `/signin?next=${encodeURIComponent(`/certificates/${FINAL}/${ME}`)}`,
    );
  });

  test('fits a 360 px wide screen without sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await mockCertificates(page);
    await page.goto(`/certificates/${FINAL}/${ME}`);
    await expect(page.getByRole('img', { name: `Certificate: ${ME}, November 2026` })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });

  test('a callsign without a certificate says so', async ({ page }) => {
    await mockCertificates(page);
    await page.goto(`/certificates/${FINAL}/G0XYZ`);
    await expect(page.getByText('There is no certificate for G0XYZ in November 2026.')).toBeVisible();
  });
});
