/** Mode groups (spec 019) in a real browser, from fixture API responses (see fixtures/end-of-game.ts). */
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { mockEndOfGame } from './fixtures/end-of-game.js';

/** A phone and FT8 month, as `expandModeChoice(['phone', 'FT8'])` writes it with radio-kit v0.10.0 (spelt out: the e2e runner cannot load the kit's TypeScript). */
const PHONE_FT8 = {
  modeChoice: ['phone', 'FT8'],
  modes: ['AM', 'C4FM', 'DIGITALVOICE', 'DMR', 'DSTAR', 'FM', 'FREEDV', 'FT8', 'LSB', 'M17', 'SSB', 'USB', 'VOI'],
};

test.describe('mode groups', () => {
  test('the rules page names a phone month in words, says what phone covers, and passes the axe scan', async ({ page }) => {
    await mockEndOfGame(page, { current: { rules: PHONE_FT8 } });
    await page.goto('/help');
    const box = page.getByRole('region', { name: /^What counts in / });
    await expect(box).toContainText('Phone and FT8 only');
    await expect(box).toContainText('Phone covers SSB, AM, FM and digital voice (D-STAR, DMR, C4FM, FreeDV, M17).');
    await expect(box).toContainText('Modes not in a group count only when named.');
    await expect(box).not.toContainText('DIGITALVOICE');
    await expect(page.getByText("Only phone and FT8 count this month; other modes don't.")).toBeVisible();
    await expect(page.getByRole('link', { name: 'how mode groups work' })).toHaveAttribute('href', '/options#mode-groups');

    const violations = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(violations.map((v) => v.id)).toEqual([]);
  });

  test('the options page explains mode groups and lists them as choices', async ({ page }) => {
    await mockEndOfGame(page);
    await page.goto('/options');
    await expect(page.locator('#mode-groups')).toContainText('Mode groups count whole families of modes');
    await expect(page.getByText(/phone \(SSB, AM, FM and digital voice\), digital \(every data mode\)/).first()).toBeVisible();
  });
});
