import { test } from '@affine-test/kit/playwright';
import {
  setViewportCenter,
  setViewportZoom,
  toViewCoord,
} from '@affine-test/kit/utils/editor';
import { waitForEditorLoad } from '@affine-test/kit/utils/page-logic';
import type { ShapeElementModel } from '@blocksuite/affine/model';
import { expect } from '@playwright/test';

test('shape fill, border and formula width project locally, preserve geometry and block deletion until unlink', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto('/');
  await waitForEditorLoad(page);
  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect(page.locator('affine-edgeless-root')).toBeVisible();
  const id = await page.evaluate(() => {
    const surface = document.querySelector(
      'affine-edgeless-root'
    )?.surfaceBlockModel;
    if (!surface) throw new Error('Missing canvas');
    const map = surface.store.spaceDoc.getMap<string>('affine:spreadsheet');
    map.set('B3', '#AD00FF');
    map.set('C3', '#334455');
    map.set('D3', '=2+3');
    return surface.addElement({
      type: 'shape',
      xywh: '[1400,500,240,140]',
      shapeType: 'rect',
      filled: false,
      fillColor: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 3,
    });
  });
  const state = () =>
    page.evaluate(id => {
      const surface = document.querySelector(
        'affine-edgeless-root'
      )?.surfaceBlockModel;
      const model = surface?.getElementById(id) as
        | ShapeElementModel
        | undefined;
      return model
        ? {
            stored: model.yMap.toJSON(),
            fill: model.displayFillColor,
            filled: model.displayFilled,
            stroke: model.displayStrokeColor,
            width: model.displayStrokeWidth,
          }
        : undefined;
    }, id);
  const select = async () => {
    await setViewportZoom(page, 1);
    await setViewportCenter(page, [1520, 570]);
    // The unfilled authored shape must be selected by its outline.
    const point = await toViewCoord(page, [1520, 501]);
    await page.mouse.click(point[0], point[1] - 45);
    await page.mouse.click(point[0], point[1]);
  };
  const stored = (await state())?.stored;
  const dialog = page.getByRole('dialog', {
    name: 'Link or edit a spreadsheet reference',
  });
  const fill = page.getByLabel('Link a spreadsheet cell · Fill color', {
    exact: true,
  });
  const border = page.getByLabel('Link a spreadsheet cell · Border color', {
    exact: true,
  });
  const width = page.getByLabel('Link a spreadsheet cell · Border thickness', {
    exact: true,
  });
  for (const [control, cell] of [
    [fill, 'B3'],
    [border, 'C3'],
    [width, 'D3'],
  ] as const) {
    await select();
    await control.click();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Spreadsheet cell').fill(cell);
    await dialog.getByRole('button', { name: 'Link', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  await expect.poll(async () => (await state())?.fill).toBe('#ad00ff');
  await expect.poll(async () => (await state())?.stroke).toBe('#334455');
  await expect.poll(async () => (await state())?.width).toBe(5);
  expect((await state())?.filled).toBe(true);
  expect((await state())?.stored).toEqual(stored);
  await select();
  await expect(
    page.getByLabel('Edit linked value · Border thickness', { exact: true })
  ).toHaveCount(0);
  const editor = page.getByLabel('Edit linked value · Fill color', {
    exact: true,
  });
  await editor.click();
  const source = page.getByRole('dialog', { name: 'Edit B3' });
  await expect(source).toBeVisible();
  await source.getByRole('textbox').fill('not a color');
  await source.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(source).toBeVisible();
  await source.getByRole('textbox').fill('#ff8800');
  await source.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(source).toHaveCount(0);
  await expect.poll(async () => (await state())?.fill).toBe('#ff8800');
  expect((await state())?.stored).toEqual(stored);
  await select();
  await page.keyboard.press('Delete');
  expect((await state())?.stored).toEqual(stored);
  for (const control of [fill, border, width]) {
    await select();
    await control.click();
    await dialog.getByRole('button', { name: 'Remove link' }).click();
    await expect(dialog).toHaveCount(0);
  }
  await expect.poll(async () => (await state())?.filled).toBe(false);
  expect((await state())?.width).toBe(3);
  expect((await state())?.stored).toEqual(stored);
  await select();
  await page.keyboard.press('Delete');
  await expect.poll(state).toBeUndefined();
});
