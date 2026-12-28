import { test } from '@affine-test/kit/playwright';
import { clickNewPageButton } from '@affine-test/kit/utils/page-logic';
import { expect } from '@playwright/test';

test('an Endless presentation renders live spreadsheet updates in its native chart', async ({
  page,
}) => {
  await page.goto('/');
  await clickNewPageButton(page, 'Live presentation');
  await page.getByTestId('switch-edgeless-mode-button').click();

  const canvas = page.locator('affine-edgeless-root');
  await canvas.locator('.spreadsheet-canvas-insert-chart').click();
  await page.getByText('Chart from spreadsheet', { exact: true }).click();
  const chart = canvas.locator('affine-edgeless-chart');
  await expect(chart).toBeInViewport();
  await chart.getByRole('button', { name: 'View data' }).click();
  const value = chart.getByRole('textbox', { name: 'Value · B2' });
  await value.fill('9');
  await value.press('Enter');
  await chart.getByRole('tab', { name: 'Chart', exact: true }).click();
  const plot = chart.getByRole('group', { name: 'Chart' });
  await expect(plot).toContainText('B2 · 9');

  // Enclose the live, existing chart in a native frame.
  await page.keyboard.press('Escape');
  const box = (await chart.boundingBox())!;
  await page.mouse.click(box.x - 24, box.y + box.height / 2);
  await page.keyboard.press('f');
  await page.mouse.move(box.x - 8, box.y - 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 8, box.y + box.height + 8, {
    steps: 8,
  });
  await page.mouse.up();
  await expect(canvas.locator('affine-frame')).toHaveCount(1);

  await page.getByTestId('presentation-toggle').click();
  await expect(
    page.getByRole('combobox', { name: 'Jump to slide' })
  ).toBeVisible();
  await expect(plot).toBeVisible();

  // A Yjs update can arrive from the same logical data while the slide is
  // active, e.g. from another tab or a synced document.
  await page.evaluate(() => {
    const root = document.querySelector('affine-edgeless-root');
    if (!root) throw new Error('Missing Endless editor');
    const map = root.store.spaceDoc.getMap<string>('affine:spreadsheet');
    map.set('B2', '42');
  });
  await expect(plot).toContainText('B2 · 42');
  await canvas.getByRole('button', { name: 'Stop presentation' }).click();
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  await expect(sheet.locator('[data-address="B2"]')).toHaveText('42');
});
