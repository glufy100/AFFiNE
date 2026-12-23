import { test } from '@affine-test/kit/playwright';
import { waitForEditorLoad } from '@affine-test/kit/utils/page-logic';
import { expect } from '@playwright/test';

test('Getting Started opens one interactive workshop with a live budget and a sheet chart', async ({
  page,
}) => {
  await page.goto('/');
  await waitForEditorLoad(page);
  const root = page.locator('affine-page-root');
  await expect(root).toContainText('Try it yourself.');
  const sidebar = page.getByRole('navigation').first();
  const link = sidebar.getByText('Editor workshop', { exact: true });
  const folder = sidebar.getByText('First Folder', { exact: true });
  if (!(await link.isVisible())) await folder.click();
  await expect(link).toHaveCount(1);
  await root.getByText('Editor workshop', { exact: true }).first().click();
  await expect(root.locator('affine-columns affine-column')).toHaveCount(2);
  const synced = root
    .locator('affine-linked-data')
    .first()
    .getByRole('textbox')
    .first();
  await expect(synced).toHaveValue('Garden');
  await synced.fill('Terrace');
  await expect(root.locator('affine-columns')).toContainText('Terrace');
  const tiles = root.locator('.dash-grid output');
  await expect(tiles).toHaveText(['2', '20']);
  const button = root.locator('affine-action-button').first();
  await button.getByRole('button', { name: 'Book flowers' }).click();
  await button.getByRole('button', { name: 'Run actions' }).click();
  await expect(root.locator('affine-database')).toContainText('Flowers');
  await expect(tiles).toHaveText(['3', '20']);
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  await sheet.locator('[data-address="B3"]').click();
  const value = sheet.getByLabel('Value or formula');
  await expect(value).toHaveValue('18');
  await value.fill('24');
  await value.press('Enter');
  await page.getByTestId('switch-page-mode-button').click();
  await expect(
    root.getByRole('button', { name: 'February · 24' })
  ).toBeVisible();
  await page.reload();
  await waitForEditorLoad(page);
  await expect(link).toHaveCount(1);
  await expect(synced).toHaveValue('Terrace');
  await expect(tiles).toHaveText(['3', '20']);
  await sidebar
    .getByText('How to use folder and Tags', { exact: true })
    .click();
  await expect(root).toContainText('hands-on guides');
  await expect(
    root.getByText('Editor workshop', { exact: true })
  ).toBeVisible();
});

test.describe('French onboarding', () => {
  test.use({ locale: 'fr-CH' });
  test('show the French workshop on a French Mac without changing the app language', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForEditorLoad(page);
    const root = page.locator('affine-page-root');
    await expect(root).toContainText('À toi de jouer.');
    await root.getByText('Atelier AFFiNE', { exact: true }).first().click();
    await expect(root.locator('affine-columns')).toContainText('Jardin');
    await expect(root.locator('affine-database')).toContainText('Goûter');
    await expect(root.locator('.dash-grid output')).toHaveText(['2', '20']);
    await expect(
      root.getByRole('button', { name: 'Réserver les fleurs' })
    ).toBeVisible();
    await expect(
      root.getByRole('button', { name: 'Février · 18' })
    ).toBeVisible();
    await expect(root).toContainText('=SOMME(B2:B4)');
  });
});
