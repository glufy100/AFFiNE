import { test } from '@affine-test/kit/playwright';
import { expect } from '@playwright/test';

test('welcome playground opens all three modes without leaving a stale editor binding', async ({
  page,
}) => {
  await page.goto('/');
  const note = page.locator('affine-page-root');
  await expect(note).toContainText('Your ideas, connected');
  await expect(note.locator('affine-image img')).toBeVisible();
  await expect(note.locator('affine-chart-block')).toHaveCount(3);
  const menu = page.getByTestId('detail-page-header-more-button');
  await menu.tap();
  await page.getByTestId('switch-spreadsheet-mode-button').tap();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  await expect(sheet.locator('[data-address="B5"]')).toHaveText('45');
  await menu.tap();
  await page.getByTestId('switch-edgeless-mode-button').tap();
  const canvas = page.locator('affine-edgeless-root');
  await expect(canvas).toBeVisible();
  await expect(
    canvas.getByRole('group', { name: 'Sales forecast' })
  ).toBeVisible();
  await expect(page.locator('.spreadsheet-canvas-card')).toBeVisible();
  await menu.tap();
  await page.getByTestId('mobile-welcome-guide').tap();
  await expect(note).toContainText('Your ideas, connected');
});
