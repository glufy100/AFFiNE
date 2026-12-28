import { test } from '@affine-test/kit/playwright';
import {
  setViewportCenter,
  setViewportZoom,
  toViewCoord,
} from '@affine-test/kit/utils/editor';
import { waitForEditorLoad } from '@affine-test/kit/utils/page-logic';
import type { ConnectorElementModel } from '@blocksuite/affine/model';
import { expect } from '@playwright/test';

test('an unlabeled native connector links, edits, transfers authority and unlinks without storing projected text or geometry', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto('/');
  await waitForEditorLoad(page);
  await expect(page.locator('affine-page-root')).toContainText(
    'Your ideas, connected'
  );
  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect(page.locator('affine-edgeless-root')).toBeVisible();

  // Native fixture outside the existing demo diagram. The feature under
  // test is the actual Link/Edit toolbar and label behavior, not drawing.
  const id = await page.evaluate(() => {
    const surface = document.querySelector(
      'affine-edgeless-root'
    )?.surfaceBlockModel;
    if (!surface) throw new Error('Missing canvas');
    return surface.addElement({
      type: 'connector',
      mode: 0,
      source: { position: [1400, 500] },
      target: { position: [1700, 500] },
      labelDisplay: false,
      strokeWidth: 3,
    });
  });

  const state = () =>
    page.evaluate(id => {
      const surface = document.querySelector(
        'affine-edgeless-root'
      )?.surfaceBlockModel;
      const element = surface?.getElementById(id) as
        | ConnectorElementModel
        | undefined;
      if (!element || element.type !== 'connector') return;
      return {
        pathReady: element.absolutePath.length >= 2,
        live: element.liveLabel,
        display: element.displayLabelXYWH,
        effectiveText: element.displayLabelText,
        hasLabel: element.hasLabel(),
        stored: element.yMap.toJSON(),
        storedText: element.text?.toString(),
        storedBounds: element.labelXYWH,
      };
    }, id);
  await expect.poll(async () => (await state())?.pathReady).toBe(true);
  const selectWire = async () => {
    await setViewportZoom(page, 1);
    await setViewportCenter(page, [1550, 500]);
    const point = await toViewCoord(page, [1550, 500]);
    await page.mouse.click(point[0], point[1]);
    return point;
  };

  await selectWire();
  const original = await state();
  expect(original?.hasLabel).toBe(false);
  expect(original?.storedText).toBeUndefined();
  expect(original?.storedBounds).toBeUndefined();
  const link = page.getByLabel('Link a spreadsheet cell', { exact: true });
  await link.focus();
  await link.press('Enter');
  const binding = page.getByRole('dialog', {
    name: 'Link or edit a spreadsheet reference',
  });
  await expect(binding).toBeVisible();
  await binding.getByLabel('Spreadsheet cell').fill('B3');
  await binding.getByLabel('Label prefix').fill('Rate ');
  await binding.getByLabel('Label suffix').fill(' Mbps');
  await binding.getByRole('button', { name: 'Link', exact: true }).click();
  await expect(binding).toHaveCount(0);

  await expect.poll(async () => (await state())?.live).toBe('Rate 18 Mbps');
  const projected = await state();
  expect(projected?.hasLabel).toBe(true);
  expect(projected?.display).toBeDefined();
  expect(projected?.stored).toEqual(original?.stored);

  // Keyboard activation of the toolbar and pointer access to the label
  // use the same canonical source dialog.
  const edit = page.getByLabel('Edit linked value', { exact: true });
  await edit.focus();
  await edit.press('Enter');
  const value = page.getByRole('dialog', { name: 'Edit B3' });
  await expect(value).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(value).toHaveCount(0);
  const [x, y, w, h] = projected!.display!;
  const labelPoint = await toViewCoord(page, [x + w / 2, y + h / 2]);
  await page.mouse.dblclick(labelPoint[0], labelPoint[1]);
  await expect(value).toBeVisible();
  const authority = value.getByRole('checkbox', { name: 'Source of truth' });
  await authority.check();
  await expect(authority).toBeChecked();
  await value.getByRole('textbox').fill('31');
  await value.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(value).toHaveCount(0);
  await expect.poll(async () => (await state())?.live).toBe('Rate 31 Mbps');
  expect((await state())?.display).toEqual(projected?.display);
  expect((await state())?.stored).toEqual(original?.stored);

  await page.getByTestId('switch-spreadsheet-mode-button').click();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  const cell = sheet.locator('[data-address="B3"]');
  await expect(cell).toHaveText('31');
  await cell.click();
  const field = sheet.getByLabel('Value or formula');
  await expect(field).not.toBeEditable();
  await page
    .getByRole('button', { name: 'Source of truth', exact: true })
    .click();
  await expect(field).toBeEditable();
  await field.fill('44');
  await field.press('Enter');

  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect.poll(async () => (await state())?.live).toBe('Rate 44 Mbps');
  await selectWire();
  await link.click();
  await expect(binding).toBeVisible();
  await binding.getByRole('button', { name: 'Remove link' }).click();
  await expect(binding).toHaveCount(0);
  await expect.poll(async () => (await state())?.live).toBeUndefined();
  expect((await state())?.hasLabel).toBe(false);
  expect((await state())?.stored).toEqual(original?.stored);
});

test('native connector style links stay local and block deletion until unlinked', async ({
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
    map.set('B3', '5');
    map.set('C3', '#123456');
    return surface.addElement({
      type: 'connector',
      mode: 0,
      source: { position: [1400, 500] },
      target: { position: [1700, 500] },
      labelDisplay: false,
      strokeWidth: 3,
      stroke: '#000000',
    });
  });
  const state = () =>
    page.evaluate(id => {
      const surface = document.querySelector(
        'affine-edgeless-root'
      )?.surfaceBlockModel;
      const model = surface?.getElementById(id) as
        | ConnectorElementModel
        | undefined;
      return model
        ? {
            pathReady: model.absolutePath.length >= 2,
            stored: model.yMap.toJSON(),
            width: model.displayStrokeWidth,
            color: model.displayStroke,
            widthBound: model.strokeWidthBound,
            colorBound: model.strokeBound,
          }
        : undefined;
    }, id);
  await expect.poll(async () => (await state())?.pathReady).toBe(true);
  const authored = (await state())?.stored;
  const select = async () => {
    await setViewportZoom(page, 1);
    await setViewportCenter(page, [1550, 500]);
    const point = await toViewCoord(page, [1550, 500]);
    // Delete may be blocked and retain selection; avoid a second click
    // on the wire becoming the native double-click Add text gesture.
    await page.mouse.click(point[0], point[1] - 50);
    await page.mouse.click(point[0], point[1]);
  };
  await select();
  const width = page.getByLabel('Link a spreadsheet cell · Border thickness', {
    exact: true,
  });
  const color = page.getByLabel('Link a spreadsheet cell · Color', {
    exact: true,
  });
  const dialog = page.getByRole('dialog', {
    name: 'Link or edit a spreadsheet reference',
  });
  for (const [control, cell] of [
    [width, 'B3'],
    [color, 'C3'],
  ] as const) {
    await control.click();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Spreadsheet cell').fill(cell);
    await dialog.getByRole('button', { name: 'Link', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  await expect.poll(async () => (await state())?.width).toBe(5);
  await expect.poll(async () => (await state())?.color).toBe('#123456');
  expect((await state())?.stored).toEqual(authored);
  await select();
  await page.keyboard.press('Delete');
  expect((await state())?.stored).toEqual(authored);
  await select();
  const edit = page.getByLabel('Edit linked value · Border thickness', {
    exact: true,
  });
  await edit.click();
  const value = page.getByRole('dialog', { name: 'Edit B3' });
  await expect(value).toBeVisible();
  await value.getByRole('textbox').fill('1000');
  await value.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(value).toBeVisible();
  expect((await state())?.width).toBe(5);
  await value.getByRole('textbox').fill('7');
  await value.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(value).toHaveCount(0);
  await expect.poll(async () => (await state())?.width).toBe(7);
  expect((await state())?.stored).toEqual(authored);
  for (const control of [width, color]) {
    await select();
    await control.click();
    await dialog.getByRole('button', { name: 'Remove link' }).click();
    await expect(dialog).toHaveCount(0);
  }
  await expect.poll(async () => (await state())?.width).toBe(3);
  expect((await state())?.stored).toEqual(authored);
  await select();
  await page.keyboard.press('Delete');
  await expect.poll(state).toBeUndefined();
});
