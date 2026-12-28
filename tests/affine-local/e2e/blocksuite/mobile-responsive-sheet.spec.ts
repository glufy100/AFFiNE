import { test } from '@affine-test/kit/playwright';
import { waitForEditorLoad } from '@affine-test/kit/utils/page-logic';
import { devices, expect } from '@playwright/test';

const phone = devices['Pixel 7'];

test.describe('narrow touch web shell', () => {
  test.use({
    viewport: phone.viewport,
    userAgent: phone.userAgent,
    deviceScaleFactor: phone.deviceScaleFactor,
    hasTouch: true,
    isMobile: true,
  });
  test.skip(
    ({ browserName }) => browserName === 'firefox',
    'Firefox does not support mobile viewport emulation'
  );

  test('opens the spreadsheet at full usable width and preserves changes without a native keyboard provider', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/');
    const note = page.locator('affine-page-root');
    await expect(note).toBeVisible({ timeout: 30000 });

    const sidebar = page.getByTestId('app-sidebar-wrapper');
    const main = page.getByTestId('main-container');
    await expect(sidebar).toHaveAttribute('data-open', 'false');
    const contentWidth = await main.evaluate(el => el.clientWidth);
    expect(contentWidth).toBeGreaterThan(phone.viewport.width - 30);

    // Navigation is still available as an overlay, not a docked 248px pane.
    await page
      .locator(
        '[data-testid="app-sidebar-arrow-button-expand"][data-show="true"]'
      )
      .tap();
    const mask = page.getByTestId('app-sidebar-float-mask');
    await expect(mask).toBeVisible();
    await expect(sidebar).toHaveAttribute('data-open', 'true');
    expect(await main.evaluate(el => el.clientWidth)).toBe(contentWidth);

    const navigation = sidebar.getByRole('navigation');
    const folder = navigation.getByText('First Folder', { exact: true });
    const example = navigation.getByText('Explore charts', { exact: true });
    if (!(await example.isVisible())) await folder.tap();
    await example.tap();
    if (await mask.isVisible()) {
      await mask.tap({ position: { x: phone.viewport.width - 20, y: 200 } });
    }
    await expect(mask).not.toBeVisible();

    const setMode = async (mode: 'page' | 'edgeless' | 'spreadsheet') => {
      const button = page.getByTestId(`switch-${mode}-mode-button`);
      if (!(await button.isVisible()))
        await page.getByTestId('detail-page-header-more-button').tap();
      await button.tap();
    };
    await setMode('spreadsheet');
    const sheet = page.getByRole('region', { name: 'Document spreadsheet' });
    const viewport = sheet.locator('.spreadsheet-viewport');
    const cell = sheet.locator('[data-address="B3"]');
    await expect(cell).toHaveText('18');
    expect(await viewport.evaluate(el => el.clientWidth)).toBeGreaterThan(300);
    // Interact by touching the actual visible grid cell, without address-field
    // navigation or scrolling as a workaround for the old compressed grid.
    await cell.tap();
    const formula = sheet.getByLabel('Value or formula');
    await formula.fill('37');
    await formula.press('Enter');

    await setMode('page');
    await expect(
      note.getByRole('button', { name: 'February · 37' })
    ).toBeVisible();
    await setMode('edgeless');
    await expect(page.locator('affine-edgeless-root')).toBeVisible();
    await setMode('page');
    await page.reload();
    await expect(note).toBeVisible({ timeout: 15000 });
    await setMode('spreadsheet');
    await expect(cell).toHaveText('37');
    expect(
      errors.filter(error => error.includes('VirtualKeyboardProvider'))
    ).toEqual([]);
  });
});

const tablet = devices['iPad (gen 7) landscape'];
test.describe('tablet touch linked database', () => {
  test.use({
    viewport: tablet.viewport,
    userAgent: tablet.userAgent,
    deviceScaleFactor: tablet.deviceScaleFactor,
    hasTouch: true,
    isMobile: true,
  });
  test.skip(
    ({ browserName }) => browserName === 'firefox',
    'Firefox does not support mobile viewport emulation'
  );
  test('initializes, edits and persists the native shared source through a responsive linked view', async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.goto('/');
    await waitForEditorLoad(page);
    const root = page.locator('affine-page-root');
    const linked = root.locator('affine-linked-data');
    const cost = linked.getByRole('spinbutton', { name: 'Cost' }).first();
    const booked = linked.getByRole('checkbox', { name: 'Booked' }).first();
    const title = linked.getByRole('textbox', { name: 'Title' }).first();
    await expect(cost).toHaveValue('12');
    await expect(cost).toBeEditable();
    await expect(booked).toBeEnabled();
    await cost.fill('23.75');
    await cost.press('Tab');
    // Check another projection, not merely the edited input's local draft.
    await expect(root.locator('.dash-grid output')).toHaveText(['2', '31.75']);
    const before = await booked.isChecked();
    await booked.tap();
    if (before) await expect(booked).not.toBeChecked();
    else await expect(booked).toBeChecked();
    await title.fill('Crêpes');
    await title.press('Tab');
    await expect(root.locator('affine-database')).toContainText('Crêpes');
    // The canonical model updates before its asynchronous worker save.
    // Wait for actual local durability, not an arbitrary timeout.
    await expect(
      linked.locator('[data-title-save-state]').first()
    ).toHaveAttribute('data-title-save-state', 'saved');
    await page.reload();
    await waitForEditorLoad(page);
    await expect(title).toHaveValue('Crêpes');
    await expect(cost).toHaveValue('23.75');
    await expect(root.locator('.dash-grid output')).toHaveText(['2', '31.75']);
    if (before) await expect(booked).not.toBeChecked();
    else await expect(booked).toBeChecked();
  });
});
