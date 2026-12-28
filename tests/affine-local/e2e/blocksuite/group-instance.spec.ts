import { test } from '@affine-test/kit/playwright';
import {
  setViewportCenter,
  setViewportZoom,
} from '@affine-test/kit/utils/editor';
import {
  clickNewPageButton,
  waitForEditorLoad,
} from '@affine-test/kit/utils/page-logic';
import type { ShapeElementModel } from '@blocksuite/affine/model';
import { expect, type Page } from '@playwright/test';

async function newCanvas(page: Page, title: string) {
  await clickNewPageButton(page, title);
  await page.locator('doc-title .inline-editor').first().press('Enter');
  await page.getByTestId('switch-edgeless-mode-button').click();
  await expect(page.locator('affine-edgeless-root')).toBeVisible();
  return page.url();
}

test('two linked group instances share canonical label edits and clear the projection when the source is trashed', async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  await page.goto('/');
  await waitForEditorLoad(page);
  const original = await newCanvas(page, 'Lab component source');
  const fixture = await page.evaluate(() => {
    const surface = document.querySelector(
      'affine-edgeless-root'
    )?.surfaceBlockModel;
    if (!surface) throw new Error('Missing canvas');
    const a = surface.addElement({
      type: 'shape',
      shapeType: 'rect',
      xywh: '[1400,500,150,100]',
      text: 'Router original',
    });
    const b = surface.addElement({
      type: 'shape',
      shapeType: 'rect',
      xywh: '[1600,500,150,100]',
      text: 'Switch original',
    });
    surface.addElement({
      type: 'shape',
      shapeType: 'rect',
      xywh: '[1850,500,150,100]',
      text: 'Excluded neighbor',
    });
    const link = surface.addElement({
      type: 'connector',
      mode: 0,
      source: { id: a, position: [1, 0.5] },
      target: { id: b, position: [0, 0.5] },
    });
    const group = surface.addElement({
      type: 'group',
      title: 'Lab components',
      children: { [a]: true, [b]: true, [link]: true },
    });
    return { group, shape: a, doc: surface.store.id };
  });

  const destination = await newCanvas(page, 'Lab component destination');
  const tool = page.getByLabel('Place linked component', { exact: true });
  const instances = page.locator('affine-component-instance');
  const add = async (center: [number, number]) => {
    await setViewportZoom(page, 1);
    await setViewportCenter(page, center);
    await expect(tool).toBeVisible();
    await tool.click();
    const picker = instances.filter({
      has: page.getByLabel('Choose source page', { exact: true }),
    });
    await expect(picker).toHaveCount(1);
    const placementId = await picker.getAttribute('data-block-id');
    expect(placementId).toBeTruthy();
    const placement = instances.and(
      page.locator(`[data-block-id='${placementId}']`)
    );
    const source = placement.getByLabel('Choose source page', { exact: true });
    await expect(
      source.locator('option', { hasText: 'Lab component source' })
    ).toBeAttached();
    await source.selectOption(fixture.doc);
    await placement
      .getByRole('button', { name: 'Lab components', exact: true })
      .click();
    await expect(placement.locator('svg.projection')).toBeVisible();
  };
  await add([1300, 500]);
  await add([1900, 500]);
  await setViewportZoom(page, 0.75);
  await setViewportCenter(page, [1600, 500]);
  await expect(instances).toHaveCount(2);
  await expect(instances.first().locator('svg.projection')).toContainText(
    'Router original'
  );
  await expect(instances.last().locator('svg.projection')).toContainText(
    'Router original'
  );
  expect((await instances.allTextContents()).join(' ')).not.toContain(
    'Excluded neighbor'
  );
  const first = instances.first();
  await first.getByRole('button', { name: 'Edit labels', exact: true }).click();
  await first
    .getByRole('button', { name: 'Router original', exact: true })
    .click();
  await first
    .getByRole('textbox', { name: 'Edit labels', exact: true })
    .fill('Updated router');
  await first.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(instances.first().locator('svg.projection')).toContainText(
    'Updated router'
  );
  await expect(instances.last().locator('svg.projection')).toContainText(
    'Updated router'
  );

  // Read the canonical fixture in a separate same-workspace tab. The
  // production picker/edit path above never copies the source payload.
  const originalTab = await context.newPage();
  await originalTab.goto(original);
  await expect(originalTab.locator('affine-edgeless-root')).toBeVisible();
  const readOriginal = () =>
    originalTab.evaluate(id => {
      const model = document
        .querySelector('affine-edgeless-root')
        ?.surfaceBlockModel?.getElementById(id) as ShapeElementModel | null;
      return model?.text?.toString();
    }, fixture.shape);
  await expect.poll(readOriginal).toBe('Updated router');
  await page.reload();
  await expect(page.locator('affine-edgeless-root')).toBeVisible();
  await setViewportZoom(page, 0.75);
  await setViewportCenter(page, [1600, 500]);
  await expect(instances).toHaveCount(2);
  await expect(instances.first().locator('svg.projection')).toContainText(
    'Updated router'
  );
  await expect(instances.last().locator('svg.projection')).toContainText(
    'Updated router'
  );
  expect(page.url()).toBe(destination);

  // Move only the fictitious source page into the trash through the real
  // document lifecycle UI. Both mounted previews must lose source content.
  await originalTab.getByTestId('header-dropDownButton').click();
  await originalTab.getByTestId('editor-option-menu-delete').click();
  await originalTab
    .getByRole('dialog', { name: 'Delete doc?' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expect(instances.first().getByRole('status')).toContainText(
    'Source unavailable'
  );
  await expect(instances.last().getByRole('status')).toContainText(
    'Source unavailable'
  );
  await expect(instances.locator('svg.projection')).toHaveCount(0);
  expect((await instances.allTextContents()).join(' ')).not.toContain(
    'Updated router'
  );
  await originalTab.close();
});
