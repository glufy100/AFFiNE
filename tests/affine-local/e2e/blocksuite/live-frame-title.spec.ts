import { test } from '@affine-test/kit/playwright';
import {
  setViewportCenter,
  setViewportZoom,
  toViewCoord,
} from '@affine-test/kit/utils/editor';
import { waitForEditorLoad } from '@affine-test/kit/utils/page-logic';
import type { FrameBlockModel } from '@blocksuite/affine/model';
import { expect } from '@playwright/test';

test('frame title is live in canvas, frame panel and active presentation without rewriting its block', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto('/');
  await waitForEditorLoad(page);
  await page.getByTestId('switch-edgeless-mode-button').click();
  const canvas = page.locator('affine-edgeless-root');
  await expect(canvas).toBeVisible();
  const id = await page.evaluate(() => {
    const root = document.querySelector('affine-edgeless-root');
    const surface = root?.surfaceBlockModel;
    if (!root || !surface) throw new Error('Missing canvas');
    const id = root.store.addBlock(
      'affine:frame',
      { xywh: '[1400,500,300,180]' },
      surface.id
    );
    const frame = root.store.getModelById(id) as FrameBlockModel;
    frame.props.title.insert('Authored slide', 0);
    root.store.spaceDoc.getMap<string>('affine:spreadsheet').set('B3', '18');
    return id;
  });
  const state = () =>
    page.evaluate(id => {
      const model = document
        .querySelector('affine-edgeless-root')
        ?.store.getModelById(id) as FrameBlockModel | undefined;
      return model
        ? {
            title: model.displayTitle,
            authored: model.props.title.toString(),
            xywh: model.xywh,
            index: model.props.presentationIndex,
            children: model.childIds,
          }
        : undefined;
    }, id);
  const select = async () => {
    await setViewportZoom(page, 1);
    await setViewportCenter(page, [1550, 590]);
    const point = await toViewCoord(page, [1400, 590]);
    await page.mouse.click(point[0] - 50, point[1]);
    const current = (await state())?.title;
    await canvas
      .locator('affine-frame-title')
      .filter({ hasText: current })
      .click();
  };
  await select();
  const original = await state();
  expect(original?.title).toBe('Authored slide');
  const link = page.getByLabel('Link a spreadsheet cell', { exact: true });
  await link.click();
  const dialog = page.getByRole('dialog', {
    name: 'Link or edit a spreadsheet reference',
  });
  await dialog.getByLabel('Spreadsheet cell').fill('B3');
  await dialog.getByLabel('Label prefix').fill('Slide ');
  await dialog.getByRole('button', { name: 'Link', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await state())?.title).toBe('Slide 18');
  await expect(
    canvas.locator('affine-frame-title').filter({ hasText: 'Slide 18' })
  ).toBeVisible();
  expect((await state())?.authored).toBe(original?.authored);
  expect((await state())?.xywh).toBe(original?.xywh);

  const tab = page.getByTestId('sidebar-tab-frame');
  if (!(await tab.isVisible()))
    await page.getByTestId('right-sidebar-toggle').click();
  await tab.click();
  const card = page
    .locator('affine-frame-card-title')
    .filter({ hasText: 'Slide 18' });
  await expect(card).toBeVisible();
  await card.locator('.card-title span').dblclick();
  const editor = page.getByRole('dialog', { name: 'Edit B3' });
  await expect(editor).toBeVisible();
  await editor.getByRole('checkbox', { name: 'Source of truth' }).check();
  await editor.getByRole('textbox').fill('27');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(
    page.locator('affine-frame-card-title').filter({ hasText: 'Slide 27' })
  ).toBeVisible();
  await expect(
    canvas.locator('affine-frame-title').filter({ hasText: 'Slide 27' })
  ).toBeVisible();
  await page.getByTestId('right-sidebar-close').click();
  await select();
  await page.keyboard.press('Delete');
  expect((await state())?.authored).toBe(original?.authored);
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  await sheet.locator('[data-address="B3"]').click();
  await expect(sheet.getByLabel('Value or formula')).not.toBeEditable();
  await page
    .getByRole('button', { name: 'Source of truth', exact: true })
    .click();
  await expect(sheet.getByLabel('Value or formula')).toBeEditable();
  await sheet.getByLabel('Value or formula').fill('35');
  await sheet.getByLabel('Value or formula').press('Enter');

  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect.poll(async () => (await state())?.title).toBe('Slide 35');
  await select();
  await page.getByTestId('presentation-toggle').click();
  const slides = page.getByRole('combobox', { name: 'Jump to slide' });
  await expect(slides).toBeVisible();
  // Presentation may start on the first ordered frame when selection was cleared.
  // Select the actual linked frame explicitly before testing its live title.
  await slides.selectOption(id);
  await expect(slides).toHaveValue(id);
  await expect(canvas.locator('.presentation-announcement')).toContainText(
    'Slide 35'
  );
  await page.evaluate(() => {
    const root = document.querySelector('affine-edgeless-root');
    if (!root) throw new Error('Missing active presentation');
    root.store.spaceDoc.getMap<string>('affine:spreadsheet').set('B3', '42');
  });
  await expect(canvas.locator('.presentation-announcement')).toContainText(
    'Slide 42'
  );
  await canvas.getByRole('button', { name: 'Stop presentation' }).click();
  await expect.poll(async () => (await state())?.title).toBe('Slide 42');
  expect((await state())?.authored).toBe(original?.authored);
  expect((await state())?.xywh).toBe(original?.xywh);
  expect((await state())?.index).toBe(original?.index);
  expect((await state())?.children).toEqual(original?.children);
  await select();
  await link.click();
  await dialog.getByRole('button', { name: 'Remove link' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await state())?.title).toBe('Authored slide');
  expect((await state())?.authored).toBe(original?.authored);
});
