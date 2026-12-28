import { readFile } from 'node:fs/promises';

import { test } from '@affine-test/kit/playwright';
import { expect } from '@playwright/test';

import { openTab } from './utils';

test('editing a sheet cell updates the chart in the mobile note and canvas', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#app-tabs').getByRole('tab', { name: 'all' }).tap();
  await page.getByTestId('doc-list-item').first().tap();
  const menu = page.getByTestId('detail-page-header-more-button');
  await menu.tap();
  await page.getByTestId('open-chart-example').tap();
  const sales = { name: 'Sales', exact: true };
  const note = page.locator('affine-page-root');
  await expect(note.getByRole('group', sales)).toContainText('February · 18');
  await menu.tap();
  await page.getByTestId('switch-spreadsheet-mode-button').tap();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  // The closing mobile menu briefly captures touches over the virtualized grid.
  await menu.tap({ trial: true });
  await sheet.locator('[data-address="B3"]').tap();
  const field = sheet.getByLabel('Value or formula');
  await field.fill('31');
  await field.press('Enter');
  await sheet
    .getByRole('button', { name: 'Insert into page', exact: true })
    .tap();
  await expect(note.getByRole('group', sales)).toContainText('February · 31');
  await page.reload();
  await expect(note.getByRole('group', sales)).toContainText('February · 31', {
    timeout: 30000,
  });
  await menu.tap();
  await page.getByTestId('switch-edgeless-mode-button').tap();
  await expect(
    page.locator('affine-edgeless-root').getByRole('group', sales)
  ).toContainText('February · 31');
});

test('the mobile document menu imports and exports CSV in spreadsheet mode', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#app-tabs').getByRole('tab', { name: 'all' }).tap();
  await page.getByTestId('doc-list-item').first().tap();
  const menu = page.getByTestId('detail-page-header-more-button');
  await menu.tap();
  await page.getByTestId('switch-spreadsheet-mode-button').tap();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  await expect(sheet).toBeVisible();
  await menu.tap();
  const picker = page.waitForEvent('filechooser');
  await page.getByTestId('import-csv').tap();
  await (
    await picker
  ).setFiles({
    name: 'mobile.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Mois;Ventes\nFévrier;18'),
  });
  await expect(sheet.locator('[data-address="B2"]')).toHaveText('18');
  await menu.tap();
  const downloaded = page.waitForEvent('download');
  await page.getByTestId('export-to-csv').tap();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe('Spreadsheet.csv');
  expect(await readFile((await file.path())!, 'utf8')).toContain(
    '"Février";"18"'
  );
});

test('tapping an unselected spreadsheet checkbox commits the change outside a selected range', async ({
  page,
}) => {
  await page.goto('/');
  await openTab(page, 'New Page');
  const menu = page.getByTestId('detail-page-header-more-button');
  const openSheet = async () => {
    await menu.tap();
    await page.getByTestId('switch-spreadsheet-mode-button').tap();
    // Wait for the closing mobile menu to release the sheet's touch target.
    await menu.tap({ trial: true });
  };
  await openSheet();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  const address = sheet.getByLabel('Go to cell');
  const jump = async (target: string) => {
    await address.tap();
    await address.fill(target);
    await address.press('Enter');
  };
  const cell = sheet.locator('[data-address="C2"]');
  await jump('C2');
  await page.getByRole('button', { name: 'Checkbox', exact: true }).tap();
  const checkbox = cell.getByRole('checkbox');
  await expect(checkbox).not.toBeChecked();
  await jump('A2:B4');
  await expect(sheet.locator('[data-address="B4"]')).toHaveAttribute(
    'data-range',
    ''
  );
  await expect(cell).not.toHaveAttribute('aria-selected', 'true');

  await checkbox.tap();
  await expect(checkbox).toBeChecked();
  await expect(cell).toHaveAttribute('aria-selected', 'true');
  await expect(address).toHaveValue('C2');
  await expect(sheet.locator('td[data-range]')).toHaveCount(0);

  await page.reload();
  await openSheet();
  await expect(checkbox).toBeChecked();
  await jump('A2:B4');
  await checkbox.tap();
  await expect(checkbox).not.toBeChecked();
});

test('keeps the landscape edgeless document menu open until it is dismissed', async ({
  page,
}) => {
  const landscape = { width: 1080, height: 810 };
  await page.setViewportSize(landscape);
  await page.goto('/');
  await openTab(page, 'New Page');
  await expect(page.locator('affine-page-root')).toBeVisible();
  const menu = page.getByTestId('detail-page-header-more-button');
  const pageMode = page.getByTestId('switch-page-mode-button');
  const canvas = page.locator('.affine-edgeless-viewport');
  await menu.tap();
  await page.getByTestId('switch-edgeless-mode-button').tap();
  await expect(canvas).toBeVisible();
  await expect(menu).toBeHidden();

  const revealMenu = async () => {
    // Wait until the sheet's exit animation no longer intercepts canvas taps.
    await expect(pageMode).toBeHidden();
    await expect(page.getByRole('dialog')).toBeHidden();
    const bounds = await canvas.boundingBox();
    if (!bounds) throw new Error('Canvas viewport is unavailable');
    await canvas.tap({ position: { x: bounds.width - 30, y: 60 } });
    await expect(menu).toBeVisible();
    await menu.tap();
    await expect(pageMode).toBeVisible();
  };
  await revealMenu();
  // Exercise the real three-second immersive timeout while the menu is open.
  await page.waitForTimeout(3500);
  await expect(pageMode).toBeVisible();

  // Rotation must not unmount the header while its menu is in use.
  await page.setViewportSize({ width: 810, height: 1080 });
  await expect(pageMode).toBeVisible();
  await page.setViewportSize(landscape);
  await expect(pageMode).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(pageMode).toBeHidden();
  await expect(menu).toBeHidden({ timeout: 10000 });

  await revealMenu();
  await pageMode.tap();
  await expect(
    page.locator('.affine-page-viewport[data-mode="page"]')
  ).toBeVisible();
  await expect(menu).toBeVisible();
});

test('the mobile example and canvas use the selected French language', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem('global-cache:i18n_lng', JSON.stringify('fr'))
  );
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await page.locator('#app-tabs').getByRole('tab', { name: 'all' }).tap();
  await page.getByTestId('doc-list-item').first().tap();
  const menu = page.getByTestId('detail-page-header-more-button');
  await menu.tap();
  const example = page.getByTestId('open-chart-example');
  await expect(example).toContainText('Découvrir les graphiques');
  await example.tap();
  const plot = { name: 'Ventes', exact: true };
  await expect(
    page.locator('affine-page-root').getByRole('group', plot)
  ).toContainText('Février · 18');
  await menu.tap();
  await page.getByTestId('switch-edgeless-mode-button').tap();
  await expect(
    page.locator('affine-edgeless-root').getByRole('group', plot)
  ).toContainText('Février · 18');
});
