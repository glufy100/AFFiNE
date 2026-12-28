import { test } from '@affine-test/kit/playwright';
import {
  setViewportCenter,
  setViewportZoom,
  toViewCoord,
} from '@affine-test/kit/utils/editor';
import { waitForEditorLoad } from '@affine-test/kit/utils/page-logic';
import { expect } from '@playwright/test';

test('live diagram labels update shared data and transfer exclusive authority', async ({
  page,
}) => {
  await page.goto('/');
  await waitForEditorLoad(page);
  await expect(page.locator('affine-page-root')).toContainText(
    'Your ideas, connected'
  );
  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect(page.locator('affine-edgeless-root')).toBeVisible();
  await setViewportZoom(page, 1);
  await setViewportCenter(page, [950, 508]);
  const point = await toViewCoord(page, [950, 508]);
  await page.mouse.dblclick(point[0], point[1]);
  const dialog = page.getByRole('dialog', { name: 'Edit B3' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveValue('18');
  const exclusive = dialog.getByRole('checkbox', { name: 'Source of truth' });
  await expect(exclusive).not.toBeChecked();
  await exclusive.check();
  await expect(exclusive).toBeChecked();
  await dialog.getByRole('textbox').fill('31');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  const cell = sheet.locator('[data-address="B3"]');
  await expect(cell).toHaveText('31');
  await cell.click();
  const value = sheet.getByLabel('Value or formula');
  await expect(value).not.toBeEditable();
  await page
    .getByRole('button', { name: 'Source of truth', exact: true })
    .click();
  await expect(value).toBeEditable();
  await value.fill('44');
  await value.press('Enter');
  await page.getByTestId('switch-page-mode-button').click();
  await expect(
    page
      .locator('affine-page-root')
      .getByRole('group', { name: 'Sales forecast' })
      .getByRole('button', { name: 'February · 44' })
  ).toBeVisible();
});

test('a diagram user can rebind a live label without the MCP', async ({
  page,
}) => {
  await page.goto('/');
  await waitForEditorLoad(page);
  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect(page.locator('affine-edgeless-root')).toBeVisible();
  await setViewportZoom(page, 1);
  await setViewportCenter(page, [950, 508]);
  const point = await toViewCoord(page, [950, 508]);
  await page.mouse.click(point[0], point[1]);
  await page.getByLabel('Link a spreadsheet cell', { exact: true }).click();
  const dialog = page.getByRole('dialog', {
    name: 'Link or edit a spreadsheet reference',
  });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Spreadsheet cell')).toHaveValue('B3');
  await dialog.getByLabel('Spreadsheet cell').fill('B2');
  await dialog.getByLabel('Label prefix').fill('Live: ');
  await dialog.getByRole('button', { name: 'Link', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const canvas = page.locator('affine-edgeless-root');
  await expect
    .poll(() =>
      canvas.evaluate(root =>
        (
          root as HTMLElement & {
            surfaceBlockModel?: {
              elementModels: Array<{
                liveLabel?: string;
                editLiveLabel?: unknown;
              }>;
            };
          }
        ).surfaceBlockModel?.elementModels.some(
          element =>
            'liveLabel' in element &&
            element.liveLabel === 'Live: 12' &&
            'editLiveLabel' in element &&
            typeof element.editLiveLabel === 'function'
        )
      )
    )
    .toBe(true);
  const edit = page.getByLabel('Edit linked value', { exact: true });
  await edit.focus();
  await expect(edit).toBeFocused();
  await edit.press('Enter');
  const value = page.getByRole('dialog', { name: 'Edit B2' });
  await expect(value).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(value).toHaveCount(0);
  await edit.focus();
  await edit.press('Space');
  await expect(value).toBeVisible();
  await value.getByRole('textbox').fill('33');
  await value.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(value).toHaveCount(0);
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  await expect(page.locator('[data-address="B2"]')).toHaveText('33');
});

test('a table reference in Note edits the same canonical sheet value', async ({
  page,
}) => {
  await page.goto('/');
  await waitForEditorLoad(page);
  const root = page.locator('affine-page-root');
  await expect(root).toContainText('Your ideas, connected');
  const cell = root.locator('affine-table').first().getByRole('cell').first();
  await cell.scrollIntoViewIfNeeded();
  await cell.hover();
  await cell.getByRole('button', { name: 'Link a spreadsheet cell' }).click();
  const picker = root.locator('.spreadsheet-reference-picker');
  await expect(picker).toBeVisible();
  await picker.getByLabel('Spreadsheet cell').fill('B3');
  await picker.getByRole('button', { name: 'Link', exact: true }).click();
  const reference = cell.locator('.spreadsheet-reference-value');
  await expect(reference).toHaveText('18');
  await reference.click();
  const dialog = page.getByRole('dialog', { name: 'Edit B3' });
  await expect(dialog).toBeVisible();
  const exclusive = dialog.getByRole('checkbox', { name: 'Source of truth' });
  await exclusive.check();
  await dialog.getByRole('textbox').fill('47');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(reference).toHaveText('47');
  await expect(
    root.getByRole('group', { name: 'Sales forecast' }).getByRole('button', {
      name: 'February · 47',
    })
  ).toBeVisible();
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  await sheet.locator('[data-address="B3"]').click();
  await expect(sheet.getByLabel('Value or formula')).not.toBeEditable();
});
