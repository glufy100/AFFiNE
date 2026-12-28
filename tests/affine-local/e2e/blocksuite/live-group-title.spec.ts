import { test } from '@affine-test/kit/playwright';
import {
  setViewportCenter,
  setViewportZoom,
  toViewCoord,
} from '@affine-test/kit/utils/editor';
import { waitForEditorLoad } from '@affine-test/kit/utils/page-logic';
import type { GroupElementModel } from '@blocksuite/affine/model';
import { expect } from '@playwright/test';

test('native group title links, transfers source authority, protects ungroup and restores its authored name', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto('/');
  await waitForEditorLoad(page);
  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect(page.locator('affine-edgeless-root')).toBeVisible();
  const fixture = await page.evaluate(() => {
    const surface = document.querySelector(
      'affine-edgeless-root'
    )?.surfaceBlockModel;
    if (!surface) throw new Error('Missing canvas');
    const first = surface.addElement({
      type: 'shape',
      xywh: '[1400,500,140,100]',
      filled: true,
      text: 'Switch',
    });
    const second = surface.addElement({
      type: 'shape',
      xywh: '[1600,500,140,100]',
      filled: true,
      text: 'Router',
    });
    const group = surface.addElement({
      type: 'group',
      title: 'Authored rack',
      children: { [first]: true, [second]: true },
    });
    return { group, first, second };
  });
  const state = () =>
    page.evaluate(({ group, first, second }) => {
      const surface = document.querySelector(
        'affine-edgeless-root'
      )?.surfaceBlockModel;
      const model = surface?.getElementById(group) as
        | GroupElementModel
        | undefined;
      return {
        title: model?.displayTitle,
        stored: model?.yMap.toJSON(),
        bounds: model?.xywh,
        childIds: model?.childIds,
        external: model?.externalXYWH,
        first: surface?.hasElementById(first),
        second: surface?.hasElementById(second),
      };
    }, fixture);
  const select = async () => {
    await setViewportZoom(page, 1);
    await setViewportCenter(page, [1570, 550]);
    const point = await toViewCoord(page, [1470, 550]);
    await page.mouse.click(point[0], point[1] - 100);
    await page.mouse.click(point[0], point[1]);
  };
  await select();
  const original = await state();
  expect(original.title).toBe('Authored rack');
  const link = page.getByLabel('Link a spreadsheet cell', { exact: true });
  await link.click();
  const dialog = page.getByRole('dialog', {
    name: 'Link or edit a spreadsheet reference',
  });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Spreadsheet cell').fill('B3');
  await dialog.getByLabel('Label prefix').fill('Rack ');
  await dialog.getByRole('button', { name: 'Link', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await state()).title).toBe('Rack 18');
  expect((await state()).stored).toEqual(original.stored);
  expect((await state()).bounds).toEqual(original.bounds);
  await select();
  const edit = page.getByLabel('Edit linked value', { exact: true });
  await edit.click();
  const source = page.getByRole('dialog', { name: 'Edit B3' });
  await expect(source).toBeVisible();
  await source.getByRole('checkbox', { name: 'Source of truth' }).check();
  await source.getByRole('textbox').fill('29');
  await source.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(source).toHaveCount(0);
  await expect.poll(async () => (await state()).title).toBe('Rack 29');
  expect((await state()).stored).toEqual(original.stored);
  await select();
  await page.keyboard.press('Control+Shift+g');
  expect((await state()).childIds).toEqual(original.childIds);
  await page.keyboard.press('Delete');
  expect((await state()).stored).toEqual(original.stored);
  await select();
  await link.click();
  await dialog.getByRole('button', { name: 'Remove link' }).click();
  // The exclusive source owner cannot be removed before transferring it.
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  const cell = sheet.locator('[data-address="B3"]');
  await cell.click();
  await expect(sheet.getByLabel('Value or formula')).not.toBeEditable();
  await page
    .getByRole('button', { name: 'Source of truth', exact: true })
    .click();
  await expect(sheet.getByLabel('Value or formula')).toBeEditable();
  await sheet.getByLabel('Value or formula').fill('35');
  await sheet.getByLabel('Value or formula').press('Enter');
  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect.poll(async () => (await state()).title).toBe('Rack 35');
  await select();
  await link.click();
  await dialog.getByRole('button', { name: 'Remove link' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await state()).title).toBe('Authored rack');
  expect((await state()).stored).toEqual(original.stored);
  expect((await state()).bounds).toEqual(original.bounds);
  await select();
  await page.keyboard.press('Control+Shift+g');
  await expect.poll(async () => (await state()).title).toBeUndefined();
  expect((await state()).first).toBe(true);
  expect((await state()).second).toBe(true);
});
