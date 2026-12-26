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
  await expect(
    sheet.getByRole('button', { name: /Default view/ })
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
