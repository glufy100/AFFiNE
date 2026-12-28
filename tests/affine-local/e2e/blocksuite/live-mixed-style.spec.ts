import { test } from '@affine-test/kit/playwright';
import {
  setViewportCenter,
  setViewportZoom,
  toViewCoord,
} from '@affine-test/kit/utils/editor';
import { waitForEditorLoad } from '@affine-test/kit/utils/page-logic';
import type {
  ConnectorElementModel,
  ShapeElementModel,
} from '@blocksuite/affine/model';
import { expect } from '@playwright/test';

test('native mixed linked and authored style controls keep unbound fields editable', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto('/');
  await waitForEditorLoad(page);
  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect(page.locator('affine-edgeless-root')).toBeVisible();
  const ids = await page.evaluate(() => {
    const surface = document.querySelector(
      'affine-edgeless-root'
    )?.surfaceBlockModel;
    if (!surface) throw new Error('Missing canvas');
    const map = surface.store.spaceDoc.getMap<string>('affine:spreadsheet');
    map.set('B3', '#123456');
    map.set('C3', '5');
    return {
      shape: surface.addElement({
        type: 'shape',
        xywh: '[1400,500,240,140]',
        shapeType: 'rect',
        filled: true,
        fillColor: '#ffffff',
        strokeColor: '#000000',
        strokeWidth: 3,
      }),
      wire: surface.addElement({
        type: 'connector',
        mode: 0,
        source: { position: [1400, 800] },
        target: { position: [1700, 800] },
        strokeWidth: 3,
        stroke: '#000000',
      }),
    };
  });
  const state = () =>
    page.evaluate(({ shape, wire }) => {
      const surface = document.querySelector(
        'affine-edgeless-root'
      )?.surfaceBlockModel;
      const node = surface?.getElementById(shape) as ShapeElementModel;
      const edge = surface?.getElementById(wire) as ConnectorElementModel;
      const map = surface?.store.spaceDoc.getMap<string>('affine:spreadsheet');
      return {
        fill: node.fillColor,
        fillDisplay: node.displayFillColor,
        border: node.strokeColor,
        shapeWidth: node.strokeWidth,
        edgeColor: edge.stroke,
        edgeWidth: edge.strokeWidth,
        edgeDisplayWidth: edge.displayStrokeWidth,
        edgeStyle: edge.strokeStyle,
        sourceFill: map?.get('B3'),
        sourceWidth: map?.get('C3'),
      };
    }, ids);
  const select = async (point: [number, number]) => {
    await setViewportZoom(page, 1);
    await setViewportCenter(page, point);
    const screen = await toViewCoord(page, point);
    await page.mouse.click(screen[0], screen[1] - 95);
    await page.mouse.click(screen[0], screen[1]);
  };
  const dialog = page.getByRole('dialog', {
    name: 'Link or edit a spreadsheet reference',
  });
  const apply = async (label: string, cell: string) => {
    await page.getByLabel(label, { exact: true }).click();
    await dialog.getByLabel('Spreadsheet cell').fill(cell);
    await dialog.getByRole('button', { name: 'Link', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  await select([1520, 570]);
  await apply('Link a spreadsheet cell · Fill color', 'B3');
  await expect.poll(async () => (await state()).fillDisplay).toBe('#123456');
  await page.getByLabel('Color', { exact: true }).click();
  const readOnlyFill = page.getByTestId('linked-style-fillColor');
  await expect(readOnlyFill).toBeVisible();
  await expect(readOnlyFill).toHaveAttribute('aria-label', /#123456/);
  await expect(
    page.getByRole('listbox', { name: 'Fill color', exact: true })
  ).toHaveCount(0);
  const border = page.getByRole('listbox', {
    name: 'Border color',
    exact: true,
  });
  await expect(border).toBeVisible();
  await border.getByLabel('LightRed', { exact: true }).click();
  await expect.poll(async () => (await state()).border).not.toBe('#000000');
  await page
    .locator('edgeless-line-width-panel')
    .getByLabel('8', { exact: true })
    .click();
  await expect.poll(async () => (await state()).shapeWidth).not.toBe(3);
  const changed = await state();
  expect(changed.fill).toBe('#ffffff');
  expect(changed.fillDisplay).toBe('#123456');
  expect(changed.sourceFill).toBe('#123456');
  await select([1550, 800]);
  await apply('Link a spreadsheet cell · Border thickness', 'C3');
  await expect.poll(async () => (await state()).edgeDisplayWidth).toBe(5);
  await page.getByLabel('Stroke style', { exact: true }).click();
  await expect(page.getByTestId('linked-style-strokeWidth')).toBeVisible();
  await expect(page.getByTestId('linked-style-strokeWidth')).toContainText(
    '5 px'
  );
  await expect(page.locator('edgeless-line-width-panel')).toHaveCount(0);
  const colors = page
    .getByRole('listbox')
    .filter({ has: page.getByLabel('LightBlue', { exact: true }) });
  await expect(colors).toBeVisible();
  await colors.getByLabel('LightBlue', { exact: true }).click();
  await expect.poll(async () => (await state()).edgeColor).not.toBe('#000000');
  // Selecting a connector color closes its menu. Reopen for line style.
  await page.getByLabel('Stroke style', { exact: true }).click();
  await page.locator('edgeless-line-styles-panel .mode-dash').click();
  await expect.poll(async () => (await state()).edgeStyle).toBe('dash');
  expect((await state()).edgeWidth).toBe(3);
  expect((await state()).edgeDisplayWidth).toBe(5);
  expect((await state()).sourceWidth).toBe('5');
  await select([1550, 800]);
  await page
    .getByLabel('Link a spreadsheet cell · Border thickness', { exact: true })
    .click();
  await dialog.getByRole('button', { name: 'Remove link' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await state()).edgeDisplayWidth).toBe(3);
  await page.getByLabel('Stroke style', { exact: true }).click();
  await expect(page.locator('edgeless-line-width-panel')).toBeVisible();
  await expect(page.getByTestId('linked-style-strokeWidth')).toHaveCount(0);
});
