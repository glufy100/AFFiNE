import { test } from '@affine-test/kit/playwright';
import {
  setViewportCenter,
  setViewportZoom,
  toViewCoord,
} from '@affine-test/kit/utils/editor';
import { waitForEditorLoad } from '@affine-test/kit/utils/page-logic';
import { expect } from '@playwright/test';

test('a duplicated demo has its own bound shape and linked budget, without changing the original', async ({
  page,
}) => {
  await page.goto('/');
  await waitForEditorLoad(page);
  const original = page.url();
  const shape = async () => {
    await page.getByTestId('switch-edgeless-mode-button').click();
    await expect(page.locator('affine-edgeless-root')).toBeVisible();
    await setViewportZoom(page, 1);
    await setViewportCenter(page, [950, 508]);
    const point = await toViewCoord(page, [950, 508]);
    await page.mouse.click(point[0], point[1]);
    await expect(
      page.getByLabel('Edit linked value', { exact: true })
    ).toBeVisible();
  };
  await shape();
  const edit = page.getByLabel('Edit linked value', { exact: true });
  const dialog = page.getByRole('dialog', { name: 'Edit B3' });
  await edit.click();
  await dialog.getByRole('textbox').fill('34');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByTestId('switch-page-mode-button').click();
  const budget = page
    .locator('affine-page-root affine-linked-data')
    .filter({ hasText: 'Linked database' })
    .first();
  const cost = budget.getByRole('spinbutton', { name: 'Cost' }).first();
  await expect(cost).toHaveValue('12');
  await page.getByTestId('header-dropDownButton').click();
  await page.getByTestId('editor-option-menu-duplicate').press('Enter');
  await page.waitForURL(url => url.href !== original);
  await waitForEditorLoad(page);
  await expect(
    budget.getByRole('button', { name: /Welcome to AFFiNE\(1\).*Event budget/ })
  ).toBeVisible();
  await expect(cost).toHaveValue('12');
  await expect(cost).toBeEditable();
  await cost.fill('56');
  await expect(cost).toHaveValue('56');
  await cost.press('Tab');
  await expect(cost).toHaveValue('56');
  await shape();
  await edit.click();
  await expect(dialog.getByRole('textbox')).toHaveValue('34');
  await dialog.getByRole('textbox').fill('37');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.goto(original);
  await waitForEditorLoad(page);
  await page.getByTestId('switch-page-mode-button').click();
  await expect(cost).toHaveValue('12');
  await shape();
  await edit.click();
  await expect(dialog.getByRole('textbox')).toHaveValue('34');
});
