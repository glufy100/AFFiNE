import { test } from '@affine-test/kit/playwright';
import {
  clickNewPageButton,
  waitForEditorLoad,
} from '@affine-test/kit/utils/page-logic';
import { expect } from '@playwright/test';

test('dashboard reads formula results and updates after editing the sheet', async ({
  page,
}) => {
  await page.goto('/');
  await clickNewPageButton(page, 'Costs');
  const sheetButton = page.getByTestId('switch-spreadsheet-mode-button');
  const noteButton = page.getByTestId('switch-page-mode-button');
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  const write = async (address: string, value: string) => {
    await sheet.locator(`[data-address="${address}"]`).click();
    const input = sheet.getByLabel('Value or formula');
    await input.fill(value);
    await input.press('Enter');
  };
  await sheetButton.click();
  await write('A1', 'Region');
  await write('B1', 'Cost');
  await write('A2', 'East');
  await write('A3', 'West');
  await write('B2', '15');
  await write('B3', '=B2*2');
  await noteButton.click();
  await page.locator('affine-paragraph rich-text').first().click();
  await page.keyboard.type('/dashboard', { delay: 45 });
  await page.getByTestId('Dashboard').click();
  const panel = page.locator('affine-linked-data');
  await panel.getByRole('button', { name: /This page/ }).click();
  await panel.getByRole('button', { name: 'Document spreadsheet' }).click();
  const widgets = panel.locator('.dash-grid article');
  const total = widgets.nth(1).locator('output');
  await expect(total).toHaveText('45');
  await expect(panel.locator('.dash-bars')).toContainText('West');
  await widgets.last().locator('summary').first().click();
  await widgets.last().getByLabel('Display').selectOption('line');
  await sheetButton.click();
  await write('B2', '20');
  await noteButton.click();
  await expect(total).toHaveText('60');
  await page.reload();
  await waitForEditorLoad(page);
  await expect(total).toHaveText('60');
  await expect(panel.locator('svg circle')).toHaveCount(2);
});
