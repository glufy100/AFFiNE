import { test } from '@affine-test/kit/electron';
import { waitForEditorLoad } from '@affine-test/kit/utils/page-logic';
import { createLocalWorkspace } from '@affine-test/kit/utils/workspace';
import { expect } from '@playwright/test';

test('a fresh desktop profile opens a hands-on guide with three connected modes', async ({
  page,
}, info) => {
  await waitForEditorLoad(page);
  const note = page.locator('affine-page-root');
  await expect(note).toContainText(
    /Your ideas, connected|Tes idées, connectées/
  );
  await expect(
    note.locator('affine-columns').first().locator('affine-column')
  ).toHaveCount(3);
  await expect(note.locator('affine-database')).toContainText(/Snacks|Goûter/);
  await expect(note.locator('affine-linked-data')).toHaveCount(5);
  await expect(note.locator('affine-action-button')).toHaveCount(2);
  await page.screenshot({
    path: info.outputPath('welcome-note.png'),
    scale: 'css',
  });
  const chartName = /Sales forecast|Prévision des ventes/;
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  await expect(sheet).toBeVisible();
  const cell = sheet.locator('[data-address="B3"]');
  await expect(cell).toHaveText('18');
  await expect(sheet.locator('[data-address="B5"]')).toHaveText('45');
  await expect(sheet.getByRole('group', { name: chartName })).toBeVisible();
  await page.screenshot({
    path: info.outputPath('welcome-tableur.png'),
    scale: 'css',
  });
  await cell.click();
  const value = sheet.getByLabel('Value or formula');
  await value.fill('24');
  await value.press('Enter');
  await expect(sheet.locator('[data-address="B5"]')).toHaveText('51');
  await page.getByTestId('switch-page-mode-button').click();
  await expect(note.getByRole('group', { name: chartName })).toContainText(
    '24'
  );
  await page.getByTestId('switch-edgeless-mode-button').click();
  const canvas = page.locator('affine-edgeless-root');
  await expect(canvas).toBeVisible();
  await expect(canvas.getByRole('group', { name: chartName })).toContainText(
    '24'
  );
  await expect(canvas.locator('affine-linked-data').first()).toContainText(
    /Budget|budget/
  );
  // Real editable models, not decorative screenshots.
  const shapes = await canvas.evaluate(el => {
    const store = (el as any).store;
    const surface = store.getModelsByFlavour('affine:surface')[0];
    return surface.elementModels.map((e: any) => e.type);
  });
  expect(
    shapes.filter((type: string) => type === 'shape').length
  ).toBeGreaterThanOrEqual(10);
  expect(shapes.filter((type: string) => type === 'connector')).toHaveLength(7);
  expect(shapes).toContain('group');
  await expect(canvas.locator('.spreadsheet-canvas-card')).toBeVisible();
  expect(shapes.filter((type: string) => type === 'brush')).toHaveLength(4);
  // The initial camera must fit the whole board, not the hidden page note.
  await expect
    .poll(async () =>
      canvas.evaluate(el => {
        const b = (el as any).gfx.viewport.viewportBounds;
        return b.x <= 0 && b.y <= 0 && b.x + b.w >= 1200 && b.y + b.h >= 1232;
      })
    )
    .toBe(true);
  await page.screenshot({
    path: info.outputPath('welcome-endless.png'),
    scale: 'css',
  });
});

test('the sidebar opens a guide on demand in an existing workspace and reuses it', async ({
  page,
}) => {
  await createLocalWorkspace({ name: 'Existing sample workspace' }, page);
  const guide = page.getByTestId('sidebar-welcome-guide');
  await expect(guide).toBeVisible();
  await guide.click();
  const note = page.locator('affine-page-root');
  await expect(note).toContainText(
    /Your ideas, connected|Tes idées, connectées/
  );
  const id = await note.evaluate(el => (el as any).store.id);
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  await expect(
    page.getByRole('region', { name: 'Document spreadsheet' })
  ).toBeVisible();
  await guide.click();
  await expect(note).toContainText(
    /Your ideas, connected|Tes idées, connectées/
  );
  expect(await note.evaluate(el => (el as any).store.id)).toBe(id);
});
