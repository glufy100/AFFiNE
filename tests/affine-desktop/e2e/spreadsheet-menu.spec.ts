import { test } from '@affine-test/kit/electron';
import {
  clickNewPageButton,
  getPageByTitle,
} from '@affine-test/kit/utils/page-logic';
import { clickSideBarAllPageButton } from '@affine-test/kit/utils/sidebar';
import { expect, type Page } from '@playwright/test';

async function reopen(page: Page, title: string) {
  await clickSideBarAllPageButton(page);
  await getPageByTitle(page, title).click();
  await expect(page.getByTestId('title-edit-button')).toHaveText(title);
}

test('the document menu changes the saved view independently of the visible tab', async ({
  page,
}) => {
  await clickNewPageButton(page, 'Opening view');
  const menu = page.getByTestId('header-dropDownButton');
  const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  await expect(sheet).toBeVisible();
  await menu.click();
  await page.getByTestId('editor-option-menu-spreadsheet').click();
  await expect(sheet).toBeVisible();
  await expect(
    page
      .getByTestId('sheet-header-actions')
      .getByRole('button', { name: 'Insert chart' })
  ).toBeVisible();
  await reopen(page, 'Opening view');
  await expect(sheet).toBeVisible();

  await menu.click();
  await expect(page.getByTestId('editor-option-menu-spreadsheet')).toHaveCount(
    0
  );
  await expect(page.getByTestId('editor-option-menu-edgeless')).toBeVisible();
  await page.getByTestId('editor-option-menu-page').click();
  await expect(sheet).toBeHidden();
  await reopen(page, 'Opening view');
  await expect(page.locator('affine-page-root')).toBeVisible();
  await expect(sheet).toBeHidden();
});

test('the document menu can select the spreadsheet directly from a note', async ({
  page,
}) => {
  await clickNewPageButton(page, 'Inventory');
  const grid = page.getByRole('region', { name: 'Document spreadsheet' });
  const more = page.getByTestId('header-dropDownButton');
  await more.click();
  await page.getByTestId('editor-option-menu-spreadsheet').click();
  await expect(grid).toBeVisible();
  await more.click();
  await expect(page.getByTestId('editor-option-menu-spreadsheet')).toHaveCount(
    0
  );
  await page.keyboard.press('Escape');
  await reopen(page, 'Inventory');
  await expect(grid).toBeVisible();
});

test('New spreadsheet in the native tray creates a separate sheet that reopens as a sheet', async ({
  page,
  electronApp,
}) => {
  await clickNewPageButton(page, 'Previous note');
  await expect(page.getByTestId('title-edit-button')).toHaveText(
    'Previous note'
  );
  // Capture the real Electron menu on its next language refresh. The OS
  // menu itself lives outside Playwright's browser accessibility tree.
  const captured = await electronApp.evaluateHandle(({ Tray }) => {
    const original = Tray.prototype.setContextMenu;
    const state: { menu?: Electron.Menu | null } = {};
    Tray.prototype.setContextMenu = function (menu) {
      state.menu = menu;
      return original.call(this, menu);
    };
    return state;
  });
  await page.evaluate(async () => {
    await window.__apis?.i18n.changeLanguage('fr');
  });
  await expect
    .poll(() =>
      captured.evaluate(state => state.menu?.items.map(item => item.label))
    )
    .toContain('Nouveau tableur');
  await captured.evaluate(state => {
    const item = state.menu?.items.find(i => i.label === 'Nouveau tableur');
    if (
      !item ||
      !item.enabled ||
      !item.icon ||
      typeof item.icon === 'string' ||
      item.icon.isEmpty()
    )
      throw new Error('Missing spreadsheet action or icon');
    Reflect.apply(item.click, item, []);
  });
  const sheet = page.locator('.affine-prototype-spreadsheet');
  await expect(sheet).toBeVisible();
  await page.getByTestId('title-edit-button').dblclick();
  const title = page.getByTestId('title-content');
  await title.fill('Budget');
  await title.blur();
  await reopen(page, 'Previous note');
  await expect(sheet).toBeHidden();
  await reopen(page, 'Budget');
  await expect(sheet).toBeVisible();
});
test('sheet actions stay beside the document menu and merged cells retain their data', async ({
  page,
}, testInfo) => {
  await clickNewPageButton(page, 'Architecture and inventory');
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  const header = page.getByTestId('sheet-header-actions');
  const insert = header.getByRole('button', { name: 'Insert chart' });
  await expect(insert).toBeVisible();
  const menu = await page.getByTestId('header-dropDownButton').boundingBox();
  const first = await insert.boundingBox();
  expect(first!.x).toBeGreaterThan(menu!.x);
  const fits = () =>
    header
      .locator('.spreadsheet-controls')
      .evaluate(el => el.scrollWidth <= el.clientWidth + 1);
  await expect.poll(fits).toBe(true);
  expect(Math.abs(first!.y - menu!.y)).toBeLessThan(10);
  const grid = page.getByRole('region', { name: 'Document spreadsheet' });
  await expect(
    page.getByRole('button', { name: /^(Paste data|Set as default)$/ })
  ).toHaveCount(0);
  await expect(grid.locator('header')).toHaveCount(0);
  const a = grid.locator('[data-address="A1"]'),
    b = grid.locator('[data-address="B1"]');
  await b.dblclick();
  await page.keyboard.type('preserved');
  await page.keyboard.press('Enter');
  await a.click();
  await b.click({ modifiers: ['Shift'] });
  await expect.poll(fits).toBe(true);
  await header
    .getByRole('button', { name: 'Merge cells', exact: true })
    .click();
  await expect(a).toHaveAttribute('colspan', '2');
  await header.getByRole('button', { name: 'Unmerge cells' }).click();
  await expect(b).toHaveText('preserved');
  for (const axis of ['column', 'row']) {
    const handle = grid.locator('.spreadsheet-resize-' + axis).first();
    const box = (await handle.boundingBox())!;
    const dimension = axis === 'column' ? 'width' : 'height';
    const before = (await a.boundingBox())![dimension];
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      box.x + box.width / 2 + (axis === 'column' ? 60 : 0),
      box.y + box.height / 2 + (axis === 'row' ? 30 : 0),
      { steps: 6 }
    );
    await page.mouse.up();
    await expect
      .poll(async () => (await a.boundingBox())![dimension])
      .toBeGreaterThan(before + 20);
  }
  await page.mouse.move(8, 8);
  await page.screenshot({
    path: testInfo.outputPath('sheet.png'),
    scale: 'css',
    clip: { x: 248, y: 40, width: 735, height: 250 },
  });
  await a.press('ControlOrMeta+Shift+v');
  await expect(page.getByRole('dialog', { name: 'Paste data' })).toBeVisible();
});

test('sheet undo and redo handle cell edits, checkbox removal, merged ranges and the single chart action', async ({
  page,
}, testInfo) => {
  await clickNewPageButton(page, 'History');
  await page.getByTestId('switch-spreadsheet-mode-button').click();
  const header = page.getByTestId('sheet-header-actions');
  const grid = page.getByRole('region', { name: 'Document spreadsheet' });
  const cell = (key: string) => grid.locator('[data-address="' + key + '"]');
  const add = header.getByRole('button', { name: 'Checkbox', exact: true });
  const remove = header.getByRole('button', {
    name: 'Remove checkbox',
    exact: true,
  });
  const insert = header.getByRole('button', { name: 'Insert chart' });
  await expect(header.getByRole('button')).toHaveCount(4);
  const source = header.getByRole('button', { name: 'Source of truth' });
  await expect(source).toBeVisible();
  await expect(source).toHaveAttribute('aria-pressed', 'false');
  await expect(
    header.getByRole('button', { name: 'Link a database' })
  ).toBeVisible();
  await expect(header.getByRole('button', { name: 'Library' })).toHaveCount(0);
  const undo = () => page.keyboard.press('ControlOrMeta+z');
  const redo = () => page.keyboard.press('ControlOrMeta+Shift+z');
  const a = cell('A1'),
    b = cell('B1'),
    box = a.getByRole('checkbox');
  await a.click();
  await add.click();
  await expect(box).not.toBeChecked();
  await remove.click();
  await expect(box).toHaveCount(0);
  await expect(a).toHaveText('');
  await undo();
  await expect(box).toBeVisible();
  await redo();
  await expect(box).toHaveCount(0);
  await add.click();
  await box.check();
  await expect(box).toBeChecked();
  await undo();
  await expect(box).not.toBeChecked();
  await redo();
  await expect(box).toBeChecked();
  await page.keyboard.press('Backspace');
  await expect(box).toHaveCount(0);
  await expect(a).toHaveText('');
  await undo();
  await expect(box).toBeChecked();
  await remove.click();
  await expect(a).toHaveText('');
  await a.dblclick();
  await page.keyboard.type('Inventory');
  await page.keyboard.press('Enter');
  await expect(a).toHaveText('Inventory');
  await undo();
  await expect(a).toHaveText('');
  await redo();
  await expect(a).toHaveText('Inventory');
  await b.dblclick();
  await page.keyboard.type('0');
  await page.keyboard.press('Enter');
  await b.click();
  await add.click();
  await remove.click();
  await expect(b).toHaveText('0');
  await a.click();
  await b.click({ modifiers: ['Shift'] });
  await header
    .getByRole('button', { name: 'Merge cells', exact: true })
    .click();
  await expect(a).toHaveAttribute('colspan', '2');
  await undo();
  await expect(b).toHaveText('0');
  await redo();
  await expect(a).toHaveAttribute('colspan', '2');
  await undo();
  await insert.click();
  await expect(grid.locator('affine-chart-view')).toHaveCount(1);
  await undo();
  await expect(grid.locator('affine-chart-view')).toHaveCount(0);
  await redo();
  await expect(grid.locator('affine-chart-view')).toHaveCount(1);
  await page.getByTestId('header-dropDownButton').click();
  await page.getByTestId('spreadsheet-library').click();
  const library = page.getByRole('dialog', { name: 'Library' });
  await expect(library).toBeVisible();
  await expect(
    library.getByRole('button', { name: 'Place', exact: true })
  ).toBeVisible();
  await expect(library.getByRole('tab')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(library).toBeHidden();
  // Select a visible range outside the floating chart instead of clicking through it.
  const address = grid.getByLabel('Go to cell');
  await address.fill('A12');
  await address.press('Enter');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await add.click();
  await expect(grid.getByRole('checkbox')).toHaveCount(4);
  await remove.click();
  await expect(grid.getByRole('checkbox')).toHaveCount(0);
  await undo();
  await expect(grid.getByRole('checkbox')).toHaveCount(4);
  await page.keyboard.press('Delete');
  await expect(grid.getByRole('checkbox')).toHaveCount(0);
  await page.mouse.move(10, 10);
  await page.screenshot({
    path: testInfo.outputPath('sheet-history.png'),
    clip: { x: 248, y: 40, width: 735, height: 260 },
  });
});
